import { db, inArray, moneyIn as moneyInTable, sql } from "@moosa/db";
import { CATEGORY_PRESETS } from "@moosa/shared";
import { shopName } from "../habits/claims";
import { localDay } from "../import/values";
import { listChecks } from "../pause/store";
import { CHAT_CONTEXT_WINDOW_DAYS } from "../purchase-context/rules";
import { todayIn } from "../review/dates";
import { insightInput } from "../review/insight";
import { getReviewDays } from "../review/service";
import { addDays, daysBetween } from "../score/util";
import type { AskRefs } from "./ask";
import {
	dayLabel,
	loadPurchases,
	loadPurchasesByIds,
	mainCurrency,
	type PackPurchase,
	type PurchaseRow,
	packPurchase,
	purchaseTitle,
} from "./purchases";

export type LookupAsk = {
	what: "none" | "purchases" | "day" | "pauses" | "told";
	from: string | null;
	to: string | null;
	merchant: string | null;
	category: string | null;
	told: string[] | null;
};

export const NO_LOOKUP: LookupAsk = {
	what: "none",
	from: null,
	to: null,
	merchant: null,
	category: null,
	told: null,
};

export const LOOKUP_MAX_ROWS = 30;
export const LOOKUP_MAX_DAYS = 31;
export const LOOKUP_BACK_DAYS = 92;
export const LOOKUP_DEFAULT_DAYS = 30;
export const DAY_BACK_DAYS = 28;
export const PAUSES_MAX = 10;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const asDate = (v: string | null) =>
	v !== null && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))
		? v
		: null;

export function clampRange(
	from: string | null,
	to: string | null,
	today: string,
): { from: string; to: string } {
	const earliest = addDays(today, -LOOKUP_BACK_DAYS);
	let end = asDate(to);
	if (end === null || end > today) end = today;
	let start = asDate(from) ?? addDays(end, -(LOOKUP_DEFAULT_DAYS - 1));
	if (start > end) [start, end] = [end, start];
	if (start < earliest) start = earliest;
	if (end < earliest) end = earliest;
	if (daysBetween(start, end) + 1 > LOOKUP_MAX_DAYS)
		start = addDays(end, -(LOOKUP_MAX_DAYS - 1));
	return { from: start, to: end };
}

const MONTHS = [
	"january",
	"february",
	"march",
	"april",
	"may",
	"june",
	"july",
	"august",
	"september",
	"october",
	"november",
	"december",
];

const monthEnd = (from: string) =>
	addDays(`${addDays(from, 31).slice(0, 8)}01`, -1);

/**
 * #197: the range the question names in words, worked out in code so a
 * missing or miscounted date from the model can't turn "last month" into the
 * last 30 days. Null when the words name no range.
 */
export function rangeFromWords(
	question: string,
	today: string,
): { from: string; to: string } | null {
	const q = question.toLowerCase();
	const thisMonth = `${today.slice(0, 8)}01`;
	if (/\b(last|previous|past) month\b/.test(q)) {
		const to = addDays(thisMonth, -1);
		return { from: `${to.slice(0, 8)}01`, to };
	}
	if (/\bthis month\b/.test(q)) return { from: thisMonth, to: today };
	const days = q.match(/\b(?:last|past) (\d{1,2}) days\b/);
	if (days) return { from: addDays(today, -(Number(days[1]) - 1)), to: today };
	const monday = addDays(
		today,
		-((new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7),
	);
	if (/\b(last|previous|past) week\b/.test(q))
		return { from: addDays(monday, -7), to: addDays(monday, -1) };
	if (/\bthis week\b/.test(q)) return { from: monday, to: today };
	if (/\byesterday\b/.test(q)) {
		const y = addDays(today, -1);
		return { from: y, to: y };
	}
	const exact = exactRange(q, today);
	if (exact) return exact;
	// "may" is mostly a verb: only "in May" names the month.
	const named = MONTHS.map((m) =>
		new RegExp(m === "may" ? "\\bin may\\b" : `\\b${m}\\b`).test(q),
	).indexOf(true);
	if (named >= 0) {
		const month = String(named + 1).padStart(2, "0");
		let from = `${today.slice(0, 4)}-${month}-01`;
		if (from > today) from = `${Number(today.slice(0, 4)) - 1}-${month}-01`;
		const end = monthEnd(from);
		return { from, to: end > today ? today : end };
	}
	return null;
}

const MONTH = `(${MONTHS.join("|")})`;
const DASH = "\\s*[-–—]\\s*";

/** A date that exists on the calendar ("2026-02-31" does not). */
const realDate = (v: string): string | null => {
	const d = asDate(v);
	return d !== null &&
		new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d
		? d
		: null;
};

/** A day of a month, in the past year (a later date is last year's). */
function dayOf(day: string, month: string, today: string): string | null {
	const m = MONTHS.indexOf(month);
	const d = Number(day);
	if (m < 0 || d < 1 || d > 31) return null;
	let date = `${today.slice(0, 4)}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
	if (date > today) date = `${Number(today.slice(0, 4)) - 1}${date.slice(4)}`;
	return realDate(date);
}

/**
 * #238: the exact words `rangeWords` writes, so "Explain 3–9 November" from
 * the money screen means those days, not the whole month.
 */
function exactRange(
	q: string,
	today: string,
): { from: string; to: string } | null {
	const two = q.match(
		new RegExp(`\\b(\\d{1,2}) ${MONTH}${DASH}(\\d{1,2}) ${MONTH}\\b`),
	);
	if (two) {
		const from = dayOf(two[1] as string, two[2] as string, today);
		const to = dayOf(two[3] as string, two[4] as string, today);
		if (from && to)
			return from <= to
				? { from, to }
				: { from: `${Number(from.slice(0, 4)) - 1}${from.slice(4)}`, to };
	}
	const same = q.match(
		new RegExp(`\\b(\\d{1,2})${DASH}(\\d{1,2}) ${MONTH}\\b`),
	);
	if (same) {
		const to = dayOf(same[2] as string, same[3] as string, today);
		const from =
			to &&
			realDate(`${to.slice(0, 8)}${(same[1] as string).padStart(2, "0")}`);
		if (from && to && from <= to) return { from, to };
	}
	const one = q.match(new RegExp(`\\b(\\d{1,2}) ${MONTH}\\b`));
	if (one) {
		const date = dayOf(one[1] as string, one[2] as string, today);
		if (date) return { from: date, to: date };
	}
	return null;
}

const rangeDay = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	day: "numeric",
	month: "long",
});

/** "1–30 November", "28 October – 3 November", "4 December". */
export function rangeWords(from: string, to: string): string {
	const [a, b] = [from, to].map((d) =>
		rangeDay.format(new Date(`${d}T12:00:00Z`)),
	);
	if (from === to) return a as string;
	if (from.slice(0, 7) === to.slice(0, 7))
		return `${Number(from.slice(8))}–${b}`;
	return `${a} – ${b}`;
}

export type LookupDeps = {
	purchases: (
		userId: string,
		from: string,
		to: string,
	) => Promise<PurchaseRow[]>;
	day: (
		userId: string,
		date: string,
	) => Promise<Record<string, unknown> | null>;
	pauses: (userId: string) => Promise<
		{
			at: string;
			site: string;
			decision: string | null;
			reason: string | null;
		}[]
	>;
	byIds: (userId: string, ids: string[]) => Promise<PurchaseRow[]>;
	moneyIn: (
		userId: string,
		ids: string[],
	) => Promise<{ amount: string; currency: string }[]>;
};

const defaults: LookupDeps = {
	purchases: loadPurchases,
	byIds: loadPurchasesByIds,
	moneyIn: async (userId, ids) =>
		ids.length === 0
			? []
			: db
					.select({
						amount: moneyInTable.amount,
						currency: moneyInTable.currency,
					})
					.from(moneyInTable)
					.where(
						sql`${moneyInTable.userId} = ${userId} and ${inArray(moneyInTable.id, ids)}`,
					),
	day: async (userId, date) => {
		const { days } = await getReviewDays(userId, date, date);
		return days[0] ? insightInput(days[0].review) : null;
	},
	pauses: async (userId) =>
		(await listChecks(userId, { limit: PAUSES_MAX })).map((c) => ({
			at: c.createdAt,
			site: c.site,
			decision: c.reflection?.decision ?? null,
			reason: c.reflection?.reason ?? null,
		})),
};

function packRows(
	rows: PurchaseRow[],
	today: string,
	refs: AskRefs,
): PackPurchase[] {
	const refOf = new Map(
		[...refs.purchases].map(([ref, p]) => [p.id, ref] as const),
	);
	const open = addDays(today, -(CHAT_CONTEXT_WINDOW_DAYS - 1));
	return rows.slice(0, LOOKUP_MAX_ROWS).map((r) => {
		let ref = refOf.get(r.id);
		if (!ref) {
			// #197: an older purchase gets a ref too, so "that one was planned"
			// can be told it has settled instead of "which purchase?".
			ref = `o${refs.purchases.size + 1}`;
			refs.purchases.set(ref, {
				id: r.id,
				title: purchaseTitle(r, today),
				settled: localDay(r.occurredAt) < open,
			});
		}
		return { ref, ...packPurchase(r, today) };
	});
}

const byNewest = (a: PurchaseRow, b: PurchaseRow) =>
	b.occurredAt.getTime() - a.occurredAt.getTime();

async function purchasesFound(
	userId: string,
	lookup: LookupAsk,
	today: string,
	refs: AskRefs,
	d: LookupDeps,
) {
	const { from, to } = clampRange(lookup.from, lookup.to, today);
	const category = (CATEGORY_PRESETS as readonly string[]).includes(
		lookup.category ?? "",
	)
		? lookup.category
		: null;
	const merchant = lookup.merchant?.trim().toLowerCase() || null;
	const matches = (await d.purchases(userId, from, to))
		.filter(
			(r) =>
				!r.fixedCost &&
				(!category || r.category === category) &&
				(!merchant || (shopName(r) ?? "").toLowerCase().includes(merchant)),
		)
		.sort(byNewest);
	const { currency, total } = mainCurrency(matches);
	return {
		what: "purchases",
		from,
		to,
		range: rangeWords(from, to),
		...(category && { category }),
		...(merchant && { merchant }),
		count: matches.length,
		total,
		currency,
		rows: packRows(matches, today, refs),
	};
}

async function dayFound(
	userId: string,
	lookup: LookupAsk,
	today: string,
	refs: AskRefs,
	d: LookupDeps,
) {
	const date = asDate(lookup.from);
	if (date === null || date >= today || date < addDays(today, -DAY_BACK_DAYS))
		return { what: "day", count: 0 };
	const review = await d.day(userId, date);
	if (!review) return { what: "day", count: 0 };
	const rows = (await d.purchases(userId, date, date))
		.filter((r) => !r.fixedCost)
		.sort(byNewest);
	return {
		what: "day",
		day: dayLabel(date, today),
		date,
		review,
		rows: packRows(rows, today, refs),
	};
}

async function toldFound(
	userId: string,
	lookup: LookupAsk,
	today: string,
	refs: AskRefs,
	d: LookupDeps,
) {
	const links = (lookup.told ?? [])
		.map((ref) => refs.told.get(ref))
		.filter((l) => l !== undefined);
	if (links.length === 0) return { what: "told", count: 0 };
	const ids = [...new Set(links.flatMap((l) => l.purchases))];
	const incomeIds = [...new Set(links.flatMap((l) => l.moneyIn))];
	const rows = (await d.byIds(userId, ids)).sort(byNewest);
	const income = await d.moneyIn(userId, incomeIds);
	const found = mainCurrency(income);
	return {
		what: "told",
		words: links.map((l) => l.words),
		count: rows.length,
		...mainCurrency(rows),
		rows: packRows(rows, today, refs),
		moneyIn: income.length ? { count: income.length, ...found } : null,
	};
}

async function pausesFound(userId: string, today: string, d: LookupDeps) {
	const rows = (await d.pauses(userId)).slice(0, PAUSES_MAX).map((p) => ({
		day: dayLabel(localDay(new Date(p.at)), today),
		site: p.site,
		decision: p.decision,
		reason: p.reason,
	}));
	return { what: "pauses", count: rows.length, rows };
}

export async function runLookup(
	userId: string,
	lookup: LookupAsk,
	at: Date,
	refs: AskRefs,
	deps: Partial<LookupDeps> = {},
): Promise<Record<string, unknown>> {
	const d: LookupDeps = { ...defaults, ...deps };
	const today = todayIn(at);
	try {
		if (lookup.what === "purchases")
			return await purchasesFound(userId, lookup, today, refs, d);
		if (lookup.what === "day")
			return await dayFound(userId, lookup, today, refs, d);
		if (lookup.what === "pauses") return await pausesFound(userId, today, d);
		if (lookup.what === "told")
			return await toldFound(userId, lookup, today, refs, d);
	} catch {
		console.warn("[moosa] lookup failed", lookup.what);
	}
	return { what: lookup.what, count: 0 };
}
