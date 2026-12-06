// Habits the AI noticed (#46), with the user's purchases: when the user lets
// the AI read their purchase details (on by default), it gets a compact list
// of them and may propose patterns the rule facts miss. Every such pattern
// comes with a claim that code recounts here; one that doesn't hold is dropped,
// and its evidence is written from the recount, never by the AI.
import type { NoticedHabitKind } from "@moosa/shared";
import { z } from "zod";
import { brandOf } from "../categorise/brands";
import { categoryLabel } from "../import/summary";
import { localDay } from "../import/values";
import type { HabitRow } from "./facts";

export const WEEKDAYS = [
	"mon",
	"tue",
	"wed",
	"thu",
	"fri",
	"sat",
	"sun",
] as const;
type Weekday = (typeof WEEKDAYS)[number];
const DAY_NAME: Record<Weekday, string> = {
	mon: "Monday",
	tue: "Tuesday",
	wed: "Wednesday",
	thu: "Thursday",
	fri: "Friday",
	sat: "Saturday",
	sun: "Sunday",
};

/** The most purchases the AI sees, newest first. */
export const PURCHASE_LIMIT = 400;

/** One purchase as the AI sees it: no time, no raw statement text, no account. */
export type PurchaseLine = {
	date: string;
	weekday: Weekday;
	merchant: string | null;
	category: string | null;
	amount: number;
	fixed: boolean;
};

export type PurchaseList = {
	currency: string;
	newest: string;
	oldest: string;
	lines: PurchaseLine[];
};

const DAY_MS = 86_400_000;
const dayNumber = (day: string) =>
	Math.floor(Date.parse(`${day}T12:00:00Z`) / DAY_MS);
const weekdayOf = (day: string) =>
	WEEKDAYS[(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7] as Weekday;

/**
 * A shop's cleaned name, or null. Only for purchases with a known category,
 * as in the rule facts: a payment to a person has none, so no person's name
 * is sent. Anything with a long run of digits (a card or account number) or
 * longer than 40 characters is left out too.
 */
export function shopName(row: HabitRow): string | null {
	const name =
		brandOf(row.merchantRaw)?.merchantName ??
		row.merchantName?.replace(/\s+/g, " ").trim();
	if (!name || name.length > 40 || /\d{4,}/.test(name)) return null;
	if (
		!row.category ||
		row.category === "other" ||
		row.category === "dont_remember"
	)
		return null;
	return name;
}

/** The user's purchases for the AI: main currency, newest first, at most 400. */
export function purchaseList(
	rows: HabitRow[],
	limit = PURCHASE_LIMIT,
): PurchaseList | null {
	const counts = new Map<string, number>();
	for (const r of rows)
		counts.set(r.currency, (counts.get(r.currency) ?? 0) + 1);
	const currency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
	if (!currency) return null;
	const lines = rows
		.filter((r) => r.currency === currency)
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
		.slice(0, limit)
		.map((r): PurchaseLine => {
			const date = localDay(r.occurredAt);
			return {
				date,
				weekday: weekdayOf(date),
				merchant: shopName(r),
				category: r.category,
				amount: Math.round(Math.abs(Number(r.amount))),
				fixed: r.fixedCost,
			};
		});
	const newest = lines[0]?.date;
	const oldest = lines.at(-1)?.date;
	if (!newest || !oldest) return null;
	return { currency, newest, oldest, lines };
}

/** The list as sent to the AI: one short array per purchase. */
export function purchasesInput(list: PurchaseList) {
	const categories = [
		...new Set(list.lines.flatMap((l) => (l.category ? [l.category] : []))),
	];
	return {
		currency: list.currency,
		newest: list.newest,
		oldest: list.oldest,
		columns: ["date", "weekday", "merchant", "category", "amount", "fixed"],
		rows: list.lines.map((l) => [
			l.date,
			l.weekday,
			l.merchant,
			l.category,
			l.amount,
			l.fixed ? 1 : 0,
		]),
		categoryLabels: Object.fromEntries(
			categories.map((c) => [c, categoryLabel(c).toLowerCase()]),
		),
	};
}

const filterSchema = z.object({
	merchant: z.string().nullable(),
	category: z.string().nullable(),
	weekday: z.enum(WEEKDAYS).nullable(),
});
export type ClaimFilter = z.infer<typeof filterSchema>;

/**
 * What a new pattern says, in a form code can recount: `count` flexible
 * purchases matching `match` in the last `days` days, and, with `among`,
 * that they are `count` of the `outOf` purchases matching `among`.
 */
export const claimSchema = z.object({
	match: filterSchema,
	among: filterSchema.nullable(),
	days: z.number(),
	count: z.number(),
	outOf: z.number().nullable(),
});
export type HabitClaim = z.infer<typeof claimSchema>;

/** Below these, a true claim is still not a habit worth pointing out. */
export const CLAIM_MINIMUM = {
	count: 4,
	perWeek: 0.5,
	/** A share of a wider group; one weekday out of seven needs more. */
	share: 0.25,
	weekdayShare: 0.35,
};

export type CheckedClaim = {
	key: string;
	kind: NoticedHabitKind;
	match: ClaimFilter;
	count: number;
	outOf: number | null;
	days: number;
	/** The period in weeks, not rounded. */
	weeks: number;
	/** Written from the recount. */
	evidence: string;
	/** Every number the habit's text may use. */
	numbers: string[];
};

export type ClaimResult =
	| { ok: true; claim: CheckedClaim }
	| { ok: false; why: string };

const FIELDS = ["merchant", "category", "weekday"] as const;
const setFields = (f: ClaimFilter) => FIELDS.filter((k) => f[k] !== null);

/** Off by at most one, or a tenth of a big number: an AI miscounting slightly. */
const close = (said: number, real: number) =>
	Math.abs(said - real) <= Math.max(1, Math.round(real * 0.1));

/** Recounts a claim against the same purchases the AI saw. */
export function checkClaim(raw: unknown, list: PurchaseList): ClaimResult {
	const parsed = claimSchema.safeParse(raw);
	if (!parsed.success) return { ok: false, why: "malformed" };
	const claim = parsed.data;

	// Names exactly as in the list (any case), so the recount means the same.
	const merchants = new Map(
		list.lines.flatMap((l) =>
			l.merchant ? [[l.merchant.toLowerCase(), l.merchant] as const] : [],
		),
	);
	const categories = new Set(
		list.lines.flatMap((l) =>
			l.category && l.category !== "other" && l.category !== "dont_remember"
				? [l.category]
				: [],
		),
	);
	const known = (f: ClaimFilter): ClaimFilter | string => {
		const merchant = f.merchant?.trim() ?? null;
		const category = f.category?.trim() ?? null;
		const shop =
			merchant === null ? null : merchants.get(merchant.toLowerCase());
		if (merchant !== null && !shop) return `unknown merchant: ${merchant}`;
		if (category !== null && !categories.has(category))
			return `unknown category: ${category}`;
		return { merchant: shop ?? null, category, weekday: f.weekday };
	};
	const match = known(claim.match);
	if (typeof match === "string") return { ok: false, why: match };
	if (!setFields(match).length) return { ok: false, why: "matches everything" };
	const among = claim.among === null ? null : known(claim.among);
	if (typeof among === "string") return { ok: false, why: among };
	if (among) {
		const wider = setFields(among);
		if (wider.some((k) => among[k] !== match[k]))
			return { ok: false, why: "among is not wider than match" };
		if (wider.length >= setFields(match).length)
			return { ok: false, why: "among is the same as match" };
	}

	const span = dayNumber(list.newest) - dayNumber(list.oldest) + 1;
	if (!Number.isInteger(claim.days) || claim.days < 7 || claim.days > span)
		return { ok: false, why: `period out of range: ${claim.days}` };
	const from = dayNumber(list.newest) - claim.days + 1;
	const period = list.lines.filter(
		(l) => !l.fixed && dayNumber(l.date) >= from,
	);
	const fits = (l: PurchaseLine, f: ClaimFilter) =>
		FIELDS.every((k) => f[k] === null || l[k] === f[k]);
	const count = period.filter((l) => fits(l, match)).length;
	const outOf = among ? period.filter((l) => fits(l, among)).length : null;
	const weeks = claim.days / 7;

	if (!close(claim.count, count))
		return { ok: false, why: `count is ${count}, not ${claim.count}` };
	if (outOf !== null && (claim.outOf === null || !close(claim.outOf, outOf)))
		return { ok: false, why: `outOf is ${outOf}, not ${claim.outOf}` };
	if (count < CLAIM_MINIMUM.count) return { ok: false, why: "too few" };
	const share = outOf ? count / outOf : null;
	if (share === null && count / weeks < CLAIM_MINIMUM.perWeek)
		return { ok: false, why: "too rare" };
	if (share !== null) {
		const extraWeekday = among && match.weekday && !among.weekday;
		const needed = extraWeekday
			? CLAIM_MINIMUM.weekdayShare
			: CLAIM_MINIMUM.share;
		if (share < needed) return { ok: false, why: "too small a share" };
	}

	const evidence = evidenceFor(match, among, count, outOf, claim.days);
	if (evidence.length > 80) return { ok: false, why: "evidence too long" };
	const key = `ai:${FIELDS.map((k) => match[k]?.toLowerCase() ?? "-").join(":")}`;
	const kind: NoticedHabitKind = match.weekday
		? "weekday"
		: match.merchant
			? "merchant"
			: "category";
	const numbers = [
		count,
		outOf,
		claim.days,
		Number.isInteger(weeks) ? weeks : null,
		share && Math.round(share * 100),
	]
		.filter((n): n is number => typeof n === "number")
		.map(String);
	return {
		ok: true,
		claim: {
			key,
			kind,
			match,
			count,
			outOf,
			days: claim.days,
			weeks,
			evidence,
			numbers,
		},
	};
}

const label = (category: string) => categoryLabel(category).toLowerCase();

/** "9 of your 12 food delivery purchases were on a Sunday", from the recount. */
function evidenceFor(
	match: ClaimFilter,
	among: ClaimFilter | null,
	count: number,
	outOf: number | null,
	days: number,
): string {
	const what = (f: ClaimFilter) =>
		[f.category ? label(f.category) : null, "purchases"]
			.filter(Boolean)
			.join(" ");
	const where = (f: ClaimFilter, many = false) =>
		[
			f.merchant ? `at ${f.merchant}` : null,
			f.weekday
				? many
					? `on ${DAY_NAME[f.weekday]}s`
					: `on a ${DAY_NAME[f.weekday]}`
				: null,
		]
			.filter(Boolean)
			.join(" ");
	if (among && outOf !== null) {
		const extra: ClaimFilter = {
			merchant: among.merchant ? null : match.merchant,
			category: among.category ? null : match.category,
			weekday: among.weekday ? null : match.weekday,
		};
		const extraWords = [
			extra.category ? `for ${label(extra.category)}` : null,
			where(extra) || null,
		]
			.filter(Boolean)
			.join(" ");
		const whose = [what(among), where(among)].filter(Boolean).join(" ");
		return `${count} of your ${outOf} ${whose} were ${extraWords}`;
	}
	return [
		`${count} ${what(match)}`,
		where(match, true),
		`in the last ${periodWords(days)}`,
	]
		.filter(Boolean)
		.join(" ");
}

/** "4 weeks" for whole weeks, else "10 days": never rounded. */
export function periodWords(days: number): string {
	if (days % 7 === 0) return days === 7 ? "week" : `${days / 7} weeks`;
	return `${days} days`;
}

/** Words that say how often or how many: none the recount could back up. */
const QUANTIFIERS = new Set([
	"every",
	"everyday",
	"always",
	"never",
	"only",
	"usually",
	"each",
]);

/** Why a new pattern's wording doesn't say what its claim says, or null. */
export function claimWordingProblem(
	text: string,
	claim: CheckedClaim,
): string | null {
	const share = claim.outOf ? claim.count / claim.outOf : null;
	for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
		if (QUANTIFIERS.has(word)) return `quantifier: ${word}`;
		// "all" and "most" only for a share the recount found.
		if (word === "all" && share !== 1) return `quantifier: ${word}`;
		if ((word === "most" || word === "mostly") && !(share && share > 0.5))
			return `quantifier: ${word}`;
	}
	return subjectProblem(text, claim.match);
}

/**
 * Why a habit's wording isn't about its subject, or null: it names the
 * subject's weekday, shop and category, and no other weekday.
 */
export function subjectProblem(
	text: string,
	{ merchant, category, weekday }: ClaimFilter,
): string | null {
	const lower = text.toLowerCase();
	if (weekday && !lower.includes(DAY_NAME[weekday].toLowerCase()))
		return "weekday not named";
	const otherDay = WEEKDAYS.find(
		(w) => w !== weekday && lower.includes(DAY_NAME[w].toLowerCase()),
	);
	if (otherDay) return `names another weekday: ${otherDay}`;
	if (merchant && !lower.includes(merchant.toLowerCase()))
		return "merchant not named";
	if (
		category &&
		!lower.includes(label(category)) &&
		!lower.includes(category.replace(/_/g, " "))
	)
		return "category not named";
	return null;
}
