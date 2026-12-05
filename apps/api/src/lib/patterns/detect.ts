/**
 * The Patterns detector (#67): which situations keep coming before a kind of
 * spending. Rules and counts only, no AI, no database. Pure.
 *
 * It looks at the 42 local days before today (never today), from the first
 * purchase on record; weekday situations take the days a nudge would
 * (`similarDates`). A day is a "case" of a situation; it is "matched" when a
 * purchase of the category happened on it (for time-based situations, within
 * that time). A pattern needs, all at once:
 *
 * 1. at least MIN_MATCHED matched days and MIN_SHARE of the cases;
 * 2. a share at least MIN_LIFT times the share outside the situation, also
 *    against the other days of the same sort (school days or free days), so a
 *    weekend habit does not turn into a "Sundays" pattern;
 * 3. a count that luck at that outside share would rarely give (MAX_CHANCE);
 * 4. a category that is not an everyday habit anyway.
 *
 * At most one pattern per category, MAX_PATTERNS in all.
 */

import type { PatternSituation, Transaction } from "@moosa/shared";
import { buildContext } from "../context";
import { detectFixedCosts } from "../review/fixed-costs";
import type { RawTransaction, RawWindow } from "../review/load";
import { median, toMoney } from "../score/util";
import {
	daysOnRecord,
	enoughEvidence,
	LOOKBACK_DAYS,
	localDay,
	localMinutes,
	longDays,
	shiftDay,
	similarDates,
	TIME_ZONE,
	weekdayPlural,
} from "./similar";
import type { DetectedPattern, Detection } from "./types";

/** Under this much history nothing is reported: 3 weeks hold 3 of a weekday. */
export const LEARNING_DAYS = 21;
/** Matched days must be at least this many times as common as elsewhere. */
export const MIN_LIFT = 2;
/**
 * Highest accepted chance of at least this many matches if the situation made
 * no difference. Many situations and categories are tried, so it is well under
 * the usual 0.05, but not so low that "4 of the last 5 long Tuesdays" is lost
 * as soon as the category is also bought now and then on other days.
 */
export const MAX_CHANCE = 0.01;
/**
 * Everyday habit: bought on at least this share of all school days, and still
 * on at least HABIT_ELSEWHERE_SHARE of the school days outside the situation.
 * The second part keeps a category whose school days are all in the situation.
 */
export const HABIT_SHARE = 0.5;
export const HABIT_ELSEWHERE_SHARE = 0.25;
/** "Went without buying food": this long after a food purchase, same day. */
export const LONG_GAP_HOURS = 6;
/**
 * Never a time-of-day pattern: buying these at a usual hour is the routine
 * itself (lunch at the canteen, the morning coffee).
 */
export const ROUTINE_CATEGORIES = new Set([
	"canteen",
	"coffee",
	"groceries",
	"transport",
]);
export const MAX_PATTERNS = 5;

// The same list as `lib/context.ts`: coffee is deliberately not food.
const FOOD = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"canteen",
]);

type Kind = PatternSituation["kind"];
type TimeOfDay = NonNullable<PatternSituation["timeOfDay"]>;
type Weekday = NonNullable<PatternSituation["weekday"]>;

/** Most specific first; breaks ties between situations of equal strength. */
const SPECIFICITY: Kind[] = [
	"long_weekday",
	"deadline",
	"gym_day",
	"weekday",
	"long_day",
	"long_since_food",
	"time_of_day",
];

type Purchase = {
	row: RawTransaction;
	date: string;
	/** Local minutes after midnight; null when only the date is real. */
	minutes: number | null;
	band: TimeOfDay | null;
};

type Candidate = {
	situation: PatternSituation;
	/** The days that are cases of the situation. */
	days: Set<string>;
	/** Compare only with days on record, as the cases are chosen. */
	onRecordOnly?: boolean;
	/** Which purchases on a case day count; all of them when absent. */
	counts?: (p: Purchase) => boolean;
};

/** Probability of at least `k` hits in `n` tries, each with probability `p`. */
function chanceOfAtLeast(k: number, n: number, p: number) {
	let term = (1 - p) ** n;
	let below = 0;
	if (p >= 1) return 1;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= ((n - i) / (i + 1)) * (p / (1 - p));
	}
	return Math.max(0, 1 - below);
}

type Found = { pattern: DetectedPattern; share: number; lift: number };

const HOUR_MINUTES = 60;
const DAY_MINUTES = 1440;
/** Before 05:00 is still the same night, for the typical time. */
const NIGHT_ENDS = 5 * HOUR_MINUTES;

const shareOf = (days: string[], hit: Set<string>) =>
	days.length ? days.filter((d) => hit.has(d)).length / days.length : 0;

/** `buildContext` owns what "morning" or "evening" means. */
const bandOf = (row: RawTransaction) =>
	buildContext({
		transaction: row,
		events: [],
		workouts: [],
		transactions: [],
	}).timeOfDay;

/** Indexed like `weekdayOf`: 0 = Sunday. */
const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const toTransaction = (row: RawTransaction): Transaction => ({
	id: row.id,
	money: { amount: row.amount, currency: row.currency },
	merchantRaw: row.merchantRaw,
	merchantName: row.merchantName,
	category: row.category,
	occurredAt: row.occurredAt.toISOString(),
	source: row.source,
});

function typicalTime(purchases: Purchase[]): string | null {
	const minutes = purchases
		.map((p) => p.minutes)
		.filter((m): m is number => m !== null)
		.map((m) => (m < NIGHT_ENDS ? m + DAY_MINUTES : m));
	const mid = median(minutes);
	if (mid === null) return null;
	const m = Math.round(mid) % DAY_MINUTES;
	const two = (n: number) => String(n).padStart(2, "0");
	return `${two(Math.floor(m / HOUR_MINUTES))}:${two(m % HOUR_MINUTES)}`;
}

/**
 * Days where LONG_GAP_HOURS passed after a food purchase with no other food
 * bought, before midnight; the value is the minute the first such gap opened.
 * Days with a date-only food purchase cannot be judged and are returned apart.
 */
function foodGaps(purchases: Purchase[]) {
	const food = new Map<string, number[]>();
	const unsure = new Set<string>();
	for (const p of purchases) {
		if (!FOOD.has(p.row.category ?? "")) continue;
		if (p.minutes === null) unsure.add(p.date);
		else food.set(p.date, [...(food.get(p.date) ?? []), p.minutes]);
	}
	const opened = new Map<string, number>();
	const gap = LONG_GAP_HOURS * HOUR_MINUTES;
	for (const [date, times] of food) {
		if (unsure.has(date)) continue;
		const sorted = [...times].sort((a, b) => a - b);
		const start = sorted.find((t, i) => {
			const next = sorted[i + 1] ?? DAY_MINUTES;
			return next - t >= gap && t + gap < DAY_MINUTES;
		});
		if (start !== undefined) opened.set(date, start + gap);
	}
	return { opened, unsure };
}

function candidates(
	raw: RawWindow,
	days: string[],
	/** From `foodGaps`: day → minute its long gap opened. */
	opened: Map<string, number>,
	today: string,
): Candidate[] {
	const long = longDays(raw.events);
	const deadlines = new Set(
		raw.events
			.filter((e) => e.kind === "deadline")
			.map((e) => localDay(e.startsAt)),
	);
	const gym = new Set(raw.workouts.map((w) => localDay(w.startedAt)));

	const out: Candidate[] = [];
	const add = (
		kind: Kind,
		label: string,
		/** A test over `days`, or the case days themselves. */
		match: ((day: string) => boolean) | string[],
		extra: {
			weekday?: Weekday;
			timeOfDay?: TimeOfDay;
			counts?: Candidate["counts"];
		} = {},
	) =>
		out.push({
			situation: {
				kind,
				weekday: extra.weekday ?? null,
				timeOfDay: extra.timeOfDay ?? null,
				label,
			},
			days: new Set(Array.isArray(match) ? match : days.filter(match)),
			counts: extra.counts,
			onRecordOnly: Array.isArray(match),
		});

	// The same days a nudge looks at (`similar.ts`), long or not.
	const similar = (weekday: number, longDay: boolean) =>
		similarDates({
			transactions: raw.transactions,
			events: raw.events,
			today,
			weekday,
			longDay,
		});
	for (let wd = 0; wd < 7; wd++) {
		const weekday = WEEKDAYS[wd];
		const plural = weekdayPlural(wd);
		add("long_weekday", `long ${plural}`, similar(wd, true), { weekday });
		add("weekday", plural, similar(wd, false), { weekday });
	}
	add("long_day", "long days", (d) => long.has(d));
	add("deadline", "deadline days", (d) => deadlines.has(d));
	add("gym_day", "gym days", (d) => gym.has(d));

	for (const band of ["morning", "afternoon", "evening", "night"] as const) {
		add("time_of_day", `${band}s`, () => true, {
			timeOfDay: band,
			counts: (p) => p.band === band,
		});
	}

	add(
		"long_since_food",
		`days with ${LONG_GAP_HOURS} hours between food purchases`,
		(d) => opened.has(d),
		{
			counts: (p) =>
				p.minutes !== null && p.minutes >= (opened.get(p.date) ?? Infinity),
		},
	);
	return out;
}

function keyOf(s: PatternSituation, category: string) {
	return [s.kind, s.weekday, s.timeOfDay, category].filter(Boolean).join(":");
}

export function detectPatterns(raw: RawWindow, now: Date): Detection {
	const today = localDay(now);
	const spending = raw.transactions
		.filter((t) => Number(t.amount) > 0)
		.map((row) => ({ row, date: localDay(row.occurredAt) }))
		.filter((p) => p.date < today)
		.sort(
			(a, b) =>
				a.row.occurredAt.getTime() - b.row.occurredAt.getTime() ||
				a.row.id.localeCompare(b.row.id),
		);
	const first = spending[0]?.date;
	const windowStart = shiftDay(today, -LOOKBACK_DAYS);
	// Newest first. A day before the first purchase on record says nothing.
	const days: string[] = [];
	for (let back = 1; back <= LOOKBACK_DAYS; back++) {
		const date = shiftDay(today, -back);
		if (!first || date < first) break;
		days.push(date);
	}

	const purchases: Purchase[] = spending
		.filter((p) => p.date >= windowStart)
		.map(({ row, date }) => ({
			row,
			date,
			minutes: row.dateOnly ? null : localMinutes(row.occurredAt),
			band: bandOf(row),
		}));
	if (days.length < LEARNING_DAYS || !purchases.length)
		return { patterns: [], learning: true };

	const fixed = new Set(
		detectFixedCosts(
			spending.map((p) => toTransaction(p.row)),
			TIME_ZONE,
		),
	);
	const byCategory = new Map<string, Purchase[]>();
	for (const p of purchases) {
		const category = p.row.category;
		if (!category || category === "other" || fixed.has(p.row.id)) continue;
		byCategory.set(category, [...(byCategory.get(category) ?? []), p]);
	}

	const schoolDays = new Set(
		raw.events
			.filter((e) => e.kind === "class")
			.map((e) => localDay(e.startsAt)),
	);
	const school = days.filter((d) => schoolDays.has(d));
	const { opened, unsure } = foodGaps(purchases);
	const situations = candidates(raw, days, opened, today);
	const onRecord = daysOnRecord(raw.transactions, raw.events);

	const patterns: Found[] = [];
	for (const [category, all] of byCategory) {
		// One currency per pattern: amounts are never added across currencies.
		const used = new Map<string, number>();
		for (const p of all)
			used.set(p.row.currency, (used.get(p.row.currency) ?? 0) + 1);
		const currency = [...used].sort(
			(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
		)[0]?.[0] as string;
		const own = all.filter((p) => p.row.currency === currency);
		const boughtOn = new Set(own.map((p) => p.date));
		const schoolShare = shareOf(school, boughtOn);

		let best: Found | null = null;
		for (const candidate of situations) {
			const { situation, days: cases, counts, onRecordOnly } = candidate;
			const timeOnly = situation.kind === "time_of_day";
			if (timeOnly && ROUTINE_CATEGORIES.has(category)) continue;
			const hits = own.filter(
				(p) => cases.has(p.date) && (!counts || counts(p)),
			);
			const matchedDays = new Set(hits.map((p) => p.date));
			const matched = matchedDays.size;
			const of = cases.size;
			if (!enoughEvidence(matched, of)) continue;

			// What "elsewhere" is: the other hours for a time of day, otherwise
			// the days that are not cases.
			let base: number;
			if (timeOnly) {
				base = shareOf(
					days,
					new Set(
						own
							.filter((p) => p.minutes !== null && !counts?.(p))
							.map((p) => p.date),
					),
				);
			} else {
				const rest = days.filter(
					(d) =>
						!cases.has(d) &&
						!(onRecordOnly && !onRecord.has(d)) &&
						!(situation.kind === "long_since_food" && unsure.has(d)),
				);
				// Nothing to compare with, so no claim that the situation matters.
				if (!rest.length) continue;
				// Compared with all other days and with the other days of the same
				// sort, whichever buys it more often.
				const mostlySchool =
					[...cases].filter((d) => schoolDays.has(d)).length * 2 > of;
				const sameSort = rest.filter((d) => schoolDays.has(d) === mostlySchool);
				base = Math.max(shareOf(rest, boughtOn), shareOf(sameSort, boughtOn));
				const schoolRest = school.filter((d) => !cases.has(d));
				if (
					schoolShare >= HABIT_SHARE &&
					schoolRest.length &&
					shareOf(schoolRest, boughtOn) >= HABIT_ELSEWHERE_SHARE
				)
					continue;
			}
			const share = matched / of;
			if (share < MIN_LIFT * base) continue;
			if (chanceOfAtLeast(matched, of, base) > MAX_CHANCE) continue;
			const lift = base ? share / base : Number.MAX_SAFE_INTEGER;

			const evidence = days
				.filter((d) => matchedDays.has(d))
				.map((date) => ({
					date,
					transactions: hits
						.filter((p) => p.date === date)
						.map((p) => toTransaction(p.row)),
				}));
			const perDay = evidence.map((e) =>
				e.transactions.reduce((sum, t) => sum + Number(t.money.amount), 0),
			);
			const total = perDay.reduce((a, b) => a + b, 0);
			const found: Found = {
				share,
				lift,
				pattern: {
					key: keyOf(situation, category),
					situation,
					category,
					matched,
					of,
					typicalTime: typicalTime(hits),
					evidence,
					usualCost: toMoney(median(perDay) ?? 0, currency),
					weeklyCost: toMoney(total / (days.length / 7), currency),
					coveredDays: days.length,
				},
			};
			if (!best || stronger(found, best) < 0) best = found;
		}
		if (best) patterns.push(best);
	}

	return {
		patterns: patterns
			.sort(stronger)
			.slice(0, MAX_PATTERNS)
			.map((f) => f.pattern),
		learning: false,
	};
}

/** Share, then cases matched, then the more specific situation, then lift. */
function stronger(a: Found, b: Found): number {
	return (
		b.share - a.share ||
		b.pattern.matched - a.pattern.matched ||
		SPECIFICITY.indexOf(a.pattern.situation.kind) -
			SPECIFICITY.indexOf(b.pattern.situation.kind) ||
		b.lift - a.lift ||
		a.pattern.key.localeCompare(b.pattern.key)
	);
}
