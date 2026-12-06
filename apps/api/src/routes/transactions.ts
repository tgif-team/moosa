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
} from "@moosa/db";
import {
	idSchema,
	injectNotificationSchema,
	type PaymentPurpose,
	type Transaction,
	transactionQuerySchema,
} from "@moosa/shared";
import { Hono } from "hono";
import { auth } from "../auth";
import { keyOf } from "../lib/categorise/names";
import { sharedAnswers } from "../lib/categorise/shared";
import { buildContext } from "../lib/context";
import { dateOnlyIds } from "../lib/date-only";
import { sharesOf, yourPart } from "../lib/money/splits";
import { refreshLater } from "../lib/moosa/refresh";
import { speakLater } from "../lib/moosa/speak";
import { notificationCategory, parseNotification } from "../lib/notification";
import {
	CHAT_CONTEXT_WINDOW_DAYS,
	contextOpen,
} from "../lib/purchase-context/rules";
import { getPurchaseContext } from "../lib/purchase-context/service";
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
		const [events, workouts, purchaseContext, purposes] = await Promise.all([
			db.query.calendarEvents.findMany({
				where: (e, { eq }) => eq(e.userId, me),
			}),
			db.query.workouts.findMany({
				where: (w, { eq }) => eq(w.userId, me),
			}),
			getPurchaseContext(row.id),
			purposesOf(me),
		]);
		const dateOnly = await dateOnlyIds(rows.map((r) => r.id));
		const timed = rows.map((r) => ({ ...r, dateOnly: dateOnly.has(r.id) }));
		return c.json({
			...toWire(row, purposes),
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
	});
