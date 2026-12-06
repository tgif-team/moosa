import { zValidator } from "@hono/zod-validator";
import {
	and,
	db,
	eq,
	localDate,
	paymentGroups,
	paymentPurposes,
	sql,
	transactions as table,
	transactionFlags,
} from "@moosa/db";
import {
	createManualPurchaseSchema,
	idSchema,
	injectNotificationSchema,
	type PaymentPurpose,
	type Transaction,
	transactionQuerySchema,
} from "@moosa/shared";
import { Hono, type MiddlewareHandler } from "hono";
import { auth } from "../auth";
import { keyOf } from "../lib/categorise/names";
import {
	SHARED_CONFIDENCE,
	sharedAnswers,
	sharedDetails,
} from "../lib/categorise/shared";
import { buildContext } from "../lib/context";
import { dateOnlyIds } from "../lib/date-only";
import { sharesOf, yourPart } from "../lib/money/splits";
import { labelsOf } from "../lib/money/store";
import { refreshLater } from "../lib/moosa/refresh";
import { speakLater } from "../lib/moosa/speak";
import {
	cleanMerchant,
	notificationCategory,
	parseNotification,
} from "../lib/notification";
import {
	CHAT_CONTEXT_WINDOW_DAYS,
	contextOpen,
} from "../lib/purchase-context/rules";
import {
	getPurchaseContext,
	savePurchaseContext,
} from "../lib/purchase-context/service";
import { aiUsesPurchaseDetails } from "../lib/settings";

type Row = typeof table.$inferSelect & { paid?: string };

const toWire = (
	row: Row,
	purposes: ReadonlyMap<string, PaymentPurpose> = new Map(),
): Transaction => ({
	id: row.id,
	money: { amount: row.amount, currency: row.currency },
	...(row.paid ? { paid: { amount: row.paid, currency: row.currency } } : {}),
	merchantRaw: row.merchantRaw,
	merchantName: row.merchantName,
	category: row.category,
	occurredAt: row.occurredAt.toISOString(),
	source: row.source,
	purpose: purposes.get(row.id) ?? null,
});

const isGuess = async (me: string, row: Row) => {
	if (!row.category) return false;
	const key = keyOf(row);
	const [labels, shared] = await Promise.all([
		labelsOf(me),
		sharedDetails([key]),
	]);
	if ([...labels.values()].some((l) => l.key === key && l.category))
		return false;
	const cached = shared.get(key);
	return (
		cached !== undefined &&
		cached.confidence < SHARED_CONFIDENCE &&
		cached.category === row.category
	);
};

async function purposesOf(me: string): Promise<Map<string, PaymentPurpose>> {
	const rows = await db
		.select({
			id: paymentPurposes.transactionId,
			category: paymentPurposes.category,
			note: paymentPurposes.note,
			groupId: paymentGroups.id,
			groupName: paymentGroups.name,
		})
		.from(paymentPurposes)
		.leftJoin(paymentGroups, eq(paymentGroups.id, paymentPurposes.groupId))
		.where(
			and(
				eq(paymentPurposes.userId, me),
				sql`${paymentPurposes.transactionId} is not null`,
			),
		);
	return new Map(
		rows.map((r) => [
			r.id ?? "",
			{
				category: r.category,
				note: r.note,
				group:
					r.groupId && r.groupName
						? { id: r.groupId, name: r.groupName }
						: null,
			},
		]),
	);
}

const userId = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id;

// Signed out is 401 before the body is looked at.
const requireUser: MiddlewareHandler<{
	Variables: { userId: string };
}> = async (c, next) => {
	const me = await userId(c.req.raw.headers);
	if (!me) return c.json({ error: "Unauthorized" }, 401);
	c.set("userId", me);
	await next();
};

const allFor = async (id: string) =>
	yourPart(
		await db.query.transactions.findMany({
			where: (t, { eq }) => eq(t.userId, id),
			orderBy: (t, { asc }) => asc(t.occurredAt),
		}),
		await sharesOf(id),
	);

export const transactions = new Hono()
	.get("/", zValidator("query", transactionQuerySchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const { date } = c.req.valid("query");
		const [rows, purposes] = await Promise.all([allFor(me), purposesOf(me)]);
		return c.json(
			rows
				.filter((r) => !date || localDate(r.occurredAt) === date)
				.map((r) => toWire(r, purposes)),
		);
	})
	.get("/:id", async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const rows = await allFor(me);
		const id = idSchema.safeParse(c.req.param("id")).data;
		const row = rows.find((r) => r.id === id);
		if (!row) return c.json({ error: "Transaction not found" }, 404);
		const [events, workouts, purchaseContext, purposes, guessed] =
			await Promise.all([
				db.query.calendarEvents.findMany({
					where: (e, { eq }) => eq(e.userId, me),
				}),
				db.query.workouts.findMany({
					where: (w, { eq }) => eq(w.userId, me),
				}),
				getPurchaseContext(row.id),
				purposesOf(me),
				isGuess(me, row).catch(() => false),
			]);
		const dateOnly = await dateOnlyIds(rows.map((r) => r.id));
		const timed = rows.map((r) => ({ ...r, dateOnly: dateOnly.has(r.id) }));
		return c.json({
			...toWire(row, purposes),
			guessed: guessed && !purposes.get(row.id)?.category,
			context: buildContext({
				transaction: { ...row, dateOnly: dateOnly.has(row.id) },
				events,
				workouts,
				transactions: timed,
			}),
			// #65: the user's answer, and whether it can still be given or changed.
			purchaseContext,
			contextOpen: contextOpen(row.occurredAt, new Date()),
			// #197: a chat answer reaches 7 days back; it can be removed as long.
			contextRemovable: contextOpen(
				row.occurredAt,
				new Date(),
				CHAT_CONTEXT_WINDOW_DAYS,
			),
		});
	})
	.post("/inject", zValidator("json", injectNotificationSchema), async (c) => {
		const me = await userId(c.req.raw.headers);
		if (!me) return c.json({ error: "Unauthorized" }, 401);
		const parsed = parseNotification(c.req.valid("json").text);
		if (!parsed) return c.json({ error: "Unknown notification format" }, 400);
		const key = keyOf({
			merchantName: parsed.merchantName,
			merchantRaw: parsed.merchantRaw,
		});
		parsed.category =
			parsed.category ??
			(await sharedAnswers([key])).get(key) ??
			(await notificationCategory(parsed, () => aiUsesPurchaseDetails(me)));
		const [row] = await db
			.insert(table)
			.values({
				...parsed,
				userId: me,
				occurredAt: new Date(),
				source: "injected",
			})
			.returning();
		speakLater(me, { type: "purchase", transactionId: row.id });
		refreshLater(me);
		return c.json(toWire(row as Row), 201);
	})
	/**
	 * #236: a purchase the bank didn't send (cash, or one it missed), added
	 * from the "+" sheet. The user's words stay its title (no brand name over
	 * them); the category comes the way an injected notification's does. A
	 * `kind` given with it is saved as the purchase's context (#65), so Moosa
	 * doesn't then ask what it was.
	 */
	.post(
		"/",
		requireUser,
		zValidator("json", createManualPurchaseSchema, (r, c) => {
			if (!r.success)
				return c.json(
					{
						error:
							r.error.issues[0]?.message ??
							"Send an amount, a few words and when it was.",
					},
					400,
				);
		}),
		async (c) => {
			const me = c.get("userId");
			const { amount, currency, what, occurredAt, dateOnly, kind } =
				c.req.valid("json");
			const category = await notificationCategory(
				{ merchantRaw: what, category: cleanMerchant(what).category },
				() => aiUsesPurchaseDetails(me),
			);
			const row = await db.transaction(async (tx) => {
				const [inserted] = await tx
					.insert(table)
					.values({
						userId: me,
						amount,
						currency,
						merchantRaw: what,
						merchantName: null,
						category,
						occurredAt: new Date(occurredAt),
						source: "manual",
					})
					.returning();
				if (dateOnly)
					await tx
						.insert(transactionFlags)
						.values({ transactionId: (inserted as Row).id, dateOnly: true });
				return inserted as Row;
			});
			const answered = kind
				? (await savePurchaseContext(me, row.id, { kind }, "transaction")).ok
				: false;
			if (!answered)
				speakLater(me, { type: "purchase", transactionId: row.id });
			refreshLater(me);
			return c.json(toWire(row), 201);
		},
	);
