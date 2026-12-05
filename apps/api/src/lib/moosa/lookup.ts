import { CATEGORY_PRESETS } from "@moosa/shared";
import { shopName } from "../habits/claims";
import { localDay } from "../import/values";
import { listChecks } from "../pause/store";
import { todayIn } from "../review/dates";
import { insightInput } from "../review/insight";
import { getReviewDays } from "../review/service";
import { addDays, daysBetween } from "../score/util";
import type { AskRefs, AskReply } from "./ask";
import {
	dayLabel,
	loadPurchases,
	type PackPurchase,
	type PurchaseRow,
	packPurchase,
} from "./purchases";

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
};

const defaults: LookupDeps = {
	purchases: loadPurchases,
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
	return rows.slice(0, LOOKUP_MAX_ROWS).map((r) => {
		const ref = refOf.get(r.id);
		return { ...(ref && { ref }), ...packPurchase(r, today) };
	});
}

const byNewest = (a: PurchaseRow, b: PurchaseRow) =>
	b.occurredAt.getTime() - a.occurredAt.getTime();

async function purchasesFound(
	userId: string,
	lookup: AskReply["lookup"],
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
	const sums = new Map<string, { n: number; total: number }>();
	for (const r of matches) {
		const s = sums.get(r.currency) ?? { n: 0, total: 0 };
		sums.set(r.currency, { n: s.n + 1, total: s.total + Number(r.amount) });
	}
	const [currency, main] = [...sums].sort((a, b) => b[1].n - a[1].n)[0] ?? [
		null,
		{ total: 0 },
	];
	return {
		what: "purchases",
		from,
		to,
		...(category && { category }),
		...(merchant && { merchant }),
		count: matches.length,
		total: main.total.toFixed(2),
		currency,
		rows: packRows(matches, today, refs),
	};
}

async function dayFound(
	userId: string,
	lookup: AskReply["lookup"],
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
	lookup: AskReply["lookup"],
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
	} catch {
		console.warn("[moosa] lookup failed", lookup.what);
	}
	return { what: lookup.what, count: 0 };
}
