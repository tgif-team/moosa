// Reads what one period needs (#238), a query per table, and hands it to
// `computePeriod`. The user's own screen: names are not masked here, and
// nothing from this file goes to an AI.
import {
	and,
	db,
	eq,
	inArray,
	patterns,
	purchaseContext,
	sql,
	transactionFlags,
	transactions,
} from "@moosa/db";
import {
	PERIOD_BACK_DAYS,
	PERIOD_MAX_DAYS,
	type PeriodSummary,
	type PeriodUnit,
	type PurchaseContextKind,
} from "@moosa/shared";
import { fillSharedLater } from "../categorise/shared";
import { FIXED_CATEGORIES, fold } from "../import/normalise";
import { localDay, localTime } from "../import/values";
import { sharesOf, yourPart } from "../money/splits";
import { keyOf, labelsOf, looksLikePerson } from "../money/store";
import type { StoredData } from "../patterns/store";
import { DAY_LOAD_WINDOW_DAYS, HARD_DAY_ASK_AT } from "../score/constants";
import { dayLoad } from "../score/day-load";
import { dayReason, hardEnough } from "../score/hard-day";
import { addDays, daysBetween } from "../score/util";
import { sortShops } from "./categorise";
import {
	type ComputeInput,
	computePeriod,
	type DayContext,
	type PeriodIn,
	type PeriodTx,
} from "./compute";
import { comparableSpans, earliest, weeksBefore } from "./dates";

/** Day context is read for periods up to this long (a quarter). */
export const CONTEXT_MAX_DAYS = 92;

/** Null when the period can be shown, else why not. */
export function periodError(
	from: string,
	to: string,
	today: string,
): string | null {
	if (from > to) return "from is after to";
	if (from > today) return "the period has not started";
	if (from < addDays(today, -PERIOD_BACK_DAYS)) return "too far back";
	if (daysBetween(from, to) + 1 > PERIOD_MAX_DAYS) return "too long";
	return null;
}

const utc = (date: string) => new Date(`${date}T00:00:00Z`);

async function firstDay(userId: string): Promise<string | null> {
	const [row] = await db
		.select({ at: sql<Date | null>`min(${transactions.occurredAt})` })
		.from(transactions)
		.where(eq(transactions.userId, userId));
	const at = row?.at ? new Date(row.at) : null;
	return at ? localDay(at) : null;
}

async function loadTxs(
	userId: string,
	from: string,
	to: string,
): Promise<PeriodTx[]> {
	const [rows, labels, shares] = await Promise.all([
		db
			.select({
				id: transactions.id,
				amount: transactions.amount,
				currency: transactions.currency,
				merchantRaw: transactions.merchantRaw,
				merchantName: transactions.merchantName,
				category: transactions.category,
				occurredAt: transactions.occurredAt,
				source: transactions.source,
				fixedCost: transactionFlags.fixedCost,
				dateOnly: transactionFlags.dateOnly,
			})
			.from(transactions)
			.leftJoin(
				transactionFlags,
				eq(transactionFlags.transactionId, transactions.id),
			)
			.where(
				sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${utc(addDays(from, -1))} and ${transactions.occurredAt} < ${utc(addDays(to, 2))}`,
			),
		labelsOf(userId),
		sharesOf(userId),
	]);
	return yourPart(rows, shares)
		.map((r) => {
			const date = localDay(r.occurredAt);
			const key = keyOf(r);
			const name = r.merchantName ?? r.merchantRaw;
			const bank = r.source === "bank" || r.source === "import";
			return {
				id: r.id,
				amount: Number(r.amount),
				currency: r.currency,
				title: name,
				category: r.category,
				occurredAt: r.occurredAt,
				date,
				time: r.dateOnly ? null : localTime(r.occurredAt).slice(0, 5),
				fixed: (r.fixedCost ?? false) || FIXED_CATEGORIES.has(r.category ?? ""),
				// Someone the user said who they are, or an unknown bank payee
				// with a person's name. Statement rows name shops too loosely
				// ("Espresso Embassy") for the name alone to say "a person".
				person:
					bank &&
					(labels.has(`out|${key}`) ||
						(r.source === "bank" &&
							r.category === null &&
							looksLikePerson(name))),
				key,
			};
		})
		.filter((t) => t.date >= from && t.date <= to);
}

/** "Payment From Nagy Anna" → "Nagy Anna": the statement's words, not the name. */
export const payerName = (raw: string) =>
	raw
		.replace(
			/^(?:payment|transfer|money|utalas)\s+(?:from|to|tol|fele)\s+/i,
			"",
		)
		.trim() || raw;

/** The same person's key on both sides: letters and digits, no accents. */
export const nameKey = (name: string) => fold(name).replace(/[^a-z0-9]/g, "");

async function loadIns(
	userId: string,
	from: string,
	to: string,
): Promise<PeriodIn[]> {
	const rows = await db.query.moneyIn.findMany({
		where: (m, { and, eq, gte, lt }) =>
			and(
				eq(m.userId, userId),
				gte(m.occurredAt, utc(addDays(from, -1))),
				lt(m.occurredAt, utc(addDays(to, 2))),
			),
	});
	return rows
		.map((r) => {
			const payer = r.payerName === null ? null : payerName(r.payerName);
			return {
				id: r.id,
				amount: Number(r.amount),
				currency: r.currency,
				payer,
				nameKey: payer ? nameKey(payer) : r.payerKey,
				key: r.payerKey,
				category: r.category,
				occurredAt: r.occurredAt,
				date: localDay(r.occurredAt),
				time: localTime(r.occurredAt).slice(0, 5),
				person: payer !== null && looksLikePerson(payer),
			};
		})
		.filter((i) => i.date >= from && i.date <= to);
}

async function loadSaid(
	userId: string,
	ids: string[],
): Promise<Map<string, PurchaseContextKind | null>> {
	if (ids.length === 0) return new Map();
	const rows = await db
		.select({
			transactionId: purchaseContext.transactionId,
			kind: purchaseContext.kind,
			note: purchaseContext.note,
		})
		.from(purchaseContext)
		.where(
			and(
				eq(purchaseContext.userId, userId),
				inArray(purchaseContext.transactionId, ids),
			),
		);
	// An emptied late answer (kept only for its settled score) is no answer.
	return new Map(
		rows.filter((r) => r.kind || r.note).map((r) => [r.transactionId, r.kind]),
	);
}

/** Purchase id → the pattern it is evidence of ("long Tuesdays"). */
async function loadLooks(userId: string): Promise<Map<string, string>> {
	const rows = await db
		.select({ data: patterns.data, verdict: patterns.verdict })
		.from(patterns)
		.where(and(eq(patterns.userId, userId), eq(patterns.active, true)));
	const out = new Map<string, string>();
	for (const r of rows) {
		if (r.verdict === "fine") continue;
		const data = r.data as unknown as StoredData;
		const label = data.situation?.label;
		if (!label) continue;
		for (const e of data.evidence ?? [])
			for (const id of e.transactionIds) out.set(id, label);
	}
	return out;
}

/** Each day's load against the user's own usual, from the calendar. */
async function loadDays(
	userId: string,
	from: string,
	through: string,
): Promise<Map<string, DayContext>> {
	const out = new Map<string, DayContext>();
	if (daysBetween(from, through) + 1 > CONTEXT_MAX_DAYS || through < from)
		return out;
	const lo = utc(addDays(from, -DAY_LOAD_WINDOW_DAYS - 1));
	const hi = utc(addDays(through, 3));
	const [events, workouts] = await Promise.all([
		db.query.calendarEvents.findMany({
			columns: { kind: true, startsAt: true, endsAt: true },
			where: (e, { and, eq, gte, lt }) =>
				and(eq(e.userId, userId), lt(e.startsAt, hi), gte(e.endsAt, lo)),
		}),
		db.query.workouts.findMany({
			columns: { startedAt: true },
			where: (x, { and, eq, gte, lt }) =>
				and(eq(x.userId, userId), gte(x.startedAt, lo), lt(x.startedAt, hi)),
		}),
	]);
	if (events.length === 0) return out;
	for (let d = from; d <= through; d = addDays(d, 1)) {
		const load = dayLoad({ date: d, events, workouts });
		if (!load) continue;
		const long = hardEnough(load) && load.heaviness >= HARD_DAY_ASK_AT;
		const deadline = load.day.deadlineSoon;
		const heavy = long || deadline;
		out.set(d, {
			date: d,
			heavy,
			deadline,
			line: heavy ? dayReason(load) : null,
		});
	}
	return out;
}

/**
 * Shops with no category get one before the counting (`categorise.ts`),
 * saved on their purchases so every screen agrees from then on.
 */
async function sortUnsorted(
	userId: string,
	txs: PeriodTx[],
	deps: { sort?: typeof sortShops } = {},
) {
	const shops = new Map<string, { name: string; ids: string[] }>();
	for (const t of txs) {
		if (t.category !== null || t.person || t.fixed) continue;
		const s = shops.get(t.key) ?? { name: t.title, ids: [] };
		s.ids.push(t.id);
		shops.set(t.key, s);
	}
	if (shops.size === 0) return;
	// Words only here: the AI step is the shared one (#253), which keeps to
	// the user's AI setting and asks each shop once for everyone.
	const sorted = await (deps.sort ?? sortShops)(
		[...shops].map(([key, s]) => ({ key, name: s.name })),
		async () => null,
	).catch(() => new Map<string, string>());
	if (sorted.size < shops.size) fillSharedLater(userId);
	for (const [key, category] of sorted) {
		const ids = shops.get(key)?.ids ?? [];
		if (ids.length === 0) continue;
		await db
			.update(transactions)
			.set({ category })
			.where(
				and(
					inArray(transactions.id, ids),
					sql`${transactions.category} is null`,
				),
			);
		for (const t of txs)
			if (t.key === key && t.category === null) t.category = category;
	}
}

export async function getPeriod(
	userId: string,
	opts: { from: string; to: string; unit: PeriodUnit; today: string },
): Promise<PeriodSummary> {
	const { from, to, unit, today } = opts;
	const through = earliest(to, today);
	const dataStart = await firstDay(userId);
	const back = earliest(
		from,
		...comparableSpans(from, through, unit, dataStart).map((s) => s.from),
		...weeksBefore(from, dataStart).map((s) => s.from),
	);
	const [txs, ins, looks, days] = await Promise.all([
		loadTxs(userId, back, to),
		loadIns(userId, from, to),
		loadLooks(userId),
		loadDays(userId, from, through),
	]);
	await sortUnsorted(userId, txs);
	const said = await loadSaid(
		userId,
		txs.filter((t) => t.date >= from).map((t) => t.id),
	);
	const input: ComputeInput = {
		from,
		to,
		through,
		today,
		unit,
		dataStart,
		txs,
		ins,
		said,
		looks,
		days,
	};
	return computePeriod(input);
}
