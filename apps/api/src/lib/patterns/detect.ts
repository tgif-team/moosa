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

import type { PatternSituation } from "@moosa/shared";
import { buildContext } from "../context";
import { detectFixedCosts } from "../review/fixed-costs";
import type { RawTransaction, RawWindow } from "../review/load";
import { median, toMoney } from "../score/util";
import { type CareOptions, detectCare, withCare } from "./care";
import {
	chanceOfAtLeast,
	DAY_MINUTES,
	HOUR_MINUTES,
	historyOf,
	toTransaction,
	typicalTime,
	type WindowPurchase,
} from "./rows";
import {
	daysOnRecord,
	enoughEvidence,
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
 * The life ↔ money situations added for "Your days" (#239) are three more
 * tries on the same purchases, so each must clear a stricter bar. Measured
 * on the random-spending test: 24 of 100 users get a pattern without them,
 * 24 with them at this bar (27 at MAX_CHANCE).
 */
export const LIFE_MAX_CHANCE = 0.001;
const LIFE_KINDS = new Set<PatternSituation["kind"]>([
	"late_day",
	"before_deadline",
	"after_workout",
]);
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
/** "Booked past 6 pm" (#239): a timed event ending at or after this. */
export const LATE_END_MIN = 18 * 60;
/** "After a workout" (#239): bought within this long after it ended. */
export const AFTER_WORKOUT_MIN = 120;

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
	"after_workout",
	"deadline",
	"before_deadline",
	"late_day",
	"gym_day",
	"weekday",
	"long_day",
	"long_since_food",
	"time_of_day",
];

type Purchase = WindowPurchase & { band: TimeOfDay | null };

type Candidate = {
	situation: PatternSituation;
	/** The days that are cases of the situation. */
	days: Set<string>;
	/** Compare only with days on record, as the cases are chosen. */
	onRecordOnly?: boolean;
	/** Which purchases on a case day count; all of them when absent. */
	counts?: (p: Purchase) => boolean;
};

type Found = { pattern: DetectedPattern; share: number; lift: number };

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
	const late = lateDays(raw.events);
	const eves = new Set([...deadlines].map((d) => shiftDay(d, -1)));
	const ends = workoutEnds(raw.workouts);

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
	add("late_day", "days booked past 6 pm", (d) => late.has(d));
	add("before_deadline", "days before a deadline", (d) => eves.has(d));
	// Only workouts with a real end: a "Trained today" tap says the day, not
	// the hour, so nothing can be "after" it.
	add("after_workout", "workouts", (d) => ends.has(d), {
		counts: (p) =>
			p.minutes !== null &&
			(ends.get(p.date) ?? []).some(
				(end) =>
					p.minutes !== null &&
					p.minutes >= end &&
					p.minutes <= end + AFTER_WORKOUT_MIN,
			),
	});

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

/** Days with a timed event that ends at or after LATE_END_MIN, local time. */
export function lateDays(
	events: { kind: string; startsAt: Date; endsAt: Date }[],
): Set<string> {
	const out = new Set<string>();
	for (const e of events) {
		if (e.kind !== "class") continue;
		const day = localDay(e.startsAt);
		// Past midnight counts as late on the day it started.
		const end =
			localDay(e.endsAt) === day ? localMinutes(e.endsAt) : DAY_MINUTES;
		if (end >= LATE_END_MIN) out.add(day);
	}
	return out;
}

/** Day → local end minutes of the recorded workouts (ones with a real length). */
export function workoutEnds(
	workouts: { startedAt: Date; endedAt?: Date | null }[],
): Map<string, number[]> {
	const out = new Map<string, number[]>();
	for (const w of workouts) {
		if (!w.endedAt || w.endedAt.getTime() <= w.startedAt.getTime()) continue;
		const day = localDay(w.startedAt);
		const end =
			localDay(w.endedAt) === day ? localMinutes(w.endedAt) : DAY_MINUTES;
		out.set(day, [...(out.get(day) ?? []), end]);
	}
	return out;
}

function keyOf(s: PatternSituation, category: string) {
	return [s.kind, s.weekday, s.timeOfDay, category].filter(Boolean).join(":");
}

export function detectPatterns(
	raw: RawWindow,
	now: Date,
	options: CareOptions = {},
): Detection {
	const history = historyOf(raw, now);
	const { today, spending, days } = history;
	const purchases: Purchase[] = history.purchases.map((p) => ({
		...p,
		band: bandOf(p.row),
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
		if (
			!category ||
			category === "other" ||
			category === "dont_remember" ||
			fixed.has(p.row.id)
		)
			continue;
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
			const maxChance = LIFE_KINDS.has(situation.kind)
				? LIFE_MAX_CHANCE
				: MAX_CHANCE;
			if (chanceOfAtLeast(matched, of, base) > maxChance) continue;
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
					occasions: [...cases]
						.sort()
						.map((date) => ({ date, happened: matchedDays.has(date) })),
					usualCost: toMoney(median(perDay) ?? 0, currency),
					weeklyCost: toMoney(total / (days.length / 7), currency),
					coveredDays: days.length,
				},
			};
			if (!best || stronger(found, best) < 0) best = found;
		}
		if (best) patterns.push(best);
	}

	const situational = patterns
		.sort(stronger)
		.slice(0, MAX_PATTERNS)
		.map((f) => f.pattern);
	return {
		patterns: withCare(
			situational,
			detectCare(raw, now, options),
			MAX_PATTERNS,
		),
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
