import { dateKey, wallAt } from "../calendar/time";
import {
	DAY_LOAD_DEAD_ZONE_Z,
	DAY_LOAD_FULL_ALL_DAYS,
	DAY_LOAD_FULL_WEEKDAY_DAYS,
	DAY_LOAD_MAX_Z,
	DAY_LOAD_MIN_DAYS,
	DAY_LOAD_MIN_SPREAD_HOURS,
	DAY_LOAD_MIN_SPREAD_MINUTES,
	DAY_LOAD_WEIGHTS,
	DAY_LOAD_WINDOW_DAYS,
	SCORE_TIME_ZONE,
	WEEKDAY_MIN_SAMPLES,
} from "./constants";
import {
	addDays,
	clamp,
	daysBetween,
	median,
	WEEKDAY_NAMES,
	weekdayIndex,
} from "./util";

/**
 * Day load (#145): how demanding a day was for THIS user, against their own
 * recent days, never against a fixed line ("7 booked hours", "after 18:00").
 * Someone who always works until 19:00 does not have an unusual day when
 * they work until 19:00. Pure; no scoring reads it yet.
 *
 * Per local day (Europe/Budapest), with the calendar's existing kinds
 * (`calendar/events.ts`):
 * - booked hours: the summed length of the "class" events (every timed
 *   event) that start that day, as `buildContext` counts `hoursBooked`;
 * - first start and last end of those events, in minutes after the day's
 *   local midnight; an event running past midnight ends after 1440;
 * - deadline soon: a "deadline" event due that day or the next one (the
 *   48 h of `deadlineWithin48h`, counted from the day's start);
 * - all-day events and workouts are reported but carry no load: an all-day
 *   event books no hours, and a workout is the user's own choice (the swap
 *   goal "on gym days" must stay a gym day, not become an excuse).
 *
 * Baseline: the days before, up to DAY_LOAD_WINDOW_DAYS (28) back and never
 * before the first day the calendar has anything. The same weekday when it
 * has WEEKDAY_MIN_SAMPLES (3) such days (empty ones count as 0 hours); else
 * every day in the window with something booked. Fewer than
 * DAY_LOAD_MIN_DAYS comparable days: no baseline, no heaviness.
 *
 * Heaviness, 0–1:
 *   z(x) = clamp((x − median) / max(IQR / 1.349, floor) − 0.5, 0, 4)
 *     (floor 1 h for hours, 60 min for times; the first half spread is a
 *     dead zone, and only heavier than usual counts)
 *   load = 0.45 · z(booked hours) + 0.35 · z(last end) + 0.20 · z(earlier start)
 *        + 0.5 · deadlineSoon · (1 − share of comparable days with one)
 *   heaviness = 1 − e^(−load)
 * So a usual day is 0, finishing 2½ h later than a regular 16:30 is 0.5,
 * and a day far past the user's usual on every count approaches 1.
 * Confidence = comparable days / 4 (weekday basis) or / 10 (all days), max 1.
 */

export type DayLoadEvent = {
	kind: "class" | "deadline" | "all_day";
	startsAt: Date | string;
	endsAt: Date | string;
};

export type DayLoadWorkout = { startedAt: Date | string };

export type DayLoadInput = {
	/** The local day to describe, YYYY-MM-DD. */
	date: string;
	/** Calendar events from at least DAY_LOAD_WINDOW_DAYS before `date` to the day after it. Titles are not read. */
	events: DayLoadEvent[];
	workouts?: DayLoadWorkout[];
	/** Defaults to Europe/Budapest. */
	timeZone?: string;
};

/** The day's own facts. */
export type DayShape = {
	bookedHours: number;
	/** Timed events ("class" kind) starting that day. */
	events: number;
	/** Minutes after local midnight; null with nothing booked. */
	firstStartMin: number | null;
	/** Minutes after local midnight, above 1440 past midnight; null with nothing booked. */
	lastEndMin: number | null;
	/** "HH:MM" of the two above. */
	firstStart: string | null;
	lastEnd: string | null;
	allDayEvents: number;
	deadlineSoon: boolean;
	workout: boolean;
};

export type Spread = { median: number; q1: number; q3: number; iqr: number };

export type DayLoadBaseline = {
	basis: "weekday" | "all_days";
	/** Comparable days the baseline is made of. */
	samples: number;
	bookedHours: Spread;
	/** Null when none of the comparable days had anything booked. */
	firstStartMin: Spread | null;
	lastEndMin: Spread | null;
	events: Spread;
	/** Share of comparable days with a deadline soon, 0–1. */
	deadlineShare: number;
};

export type DayComparison = {
	/** Hours more (negative: fewer) than the usual median. */
	bookedHoursDelta: number;
	/** Where the day's booked hours fall among the comparable days, 0–1 (mid-rank). */
	bookedHoursPercentile: number;
	/** Comparable days with fewer booked hours than this one. */
	moreHoursThanDays: number;
	/** Minutes later (negative: earlier) than the usual last end; null without both. */
	lastEndDeltaMin: number | null;
	/** Minutes earlier (negative: later) than the usual first start; null without both. */
	firstStartEarlierMin: number | null;
	eventsDelta: number;
	/** The capped, heavier-only deviations that make up the load. */
	z: { bookedHours: number; lateEnd: number; earlyStart: number };
};

export type DayLoad = {
	date: string;
	day: DayShape;
	baseline: DayLoadBaseline | null;
	compared: DayComparison | null;
	/** 0–1, rounded to 2 decimals; null without a baseline. */
	heaviness: number | null;
	/** 0–1 by baseline size; 0 without a baseline. */
	confidence: number;
	/** Short plain-English lines for a reason line or the AI. No event titles. */
	facts: string[];
};

const MIN_PER_DAY = 1440;
const IQR_TO_SIGMA = 1.349;

const ms = (d: Date | string) =>
	typeof d === "string" ? Date.parse(d) : d.getTime();

/** Local date and minutes after that date's midnight. */
function local(at: number, timeZone: string) {
	const w = wallAt(at, timeZone);
	return { date: dateKey(w), min: w.h * 60 + w.mi };
}

/** Minutes after `date`'s local midnight (beyond 1440 on later days). */
function minutesFrom(date: string, at: number, timeZone: string) {
	const l = local(at, timeZone);
	return daysBetween(date, l.date) * MIN_PER_DAY + l.min;
}

export const clock = (min: number) => {
	const m = ((Math.round(min) % MIN_PER_DAY) + MIN_PER_DAY) % MIN_PER_DAY;
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Linear-interpolated quantile, q in 0–1. */
function quantile(sorted: number[], q: number): number {
	const pos = (sorted.length - 1) * q;
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function spread(xs: number[]): Spread | null {
	if (xs.length === 0) return null;
	const s = [...xs].sort((a, b) => a - b);
	const q1 = quantile(s, 0.25);
	const q3 = quantile(s, 0.75);
	return { median: median(s) ?? 0, q1, q3, iqr: q3 - q1 };
}

function percentile(xs: number[], x: number): number {
	const below = xs.filter((v) => v < x).length;
	const equal = xs.filter((v) => v === x).length;
	return (below + equal / 2) / xs.length;
}

function z(x: number, s: Spread, floor: number): number {
	const scale = Math.max(s.iqr / IQR_TO_SIGMA, floor);
	return clamp(
		(x - s.median) / scale - DAY_LOAD_DEAD_ZONE_Z,
		0,
		DAY_LOAD_MAX_Z,
	);
}

type Index = {
	timeZone: string;
	/** First local day with any event: the calendar's coverage starts here. */
	since: string;
	timed: Map<string, { start: number; end: number }[]>;
	deadlines: Set<string>;
	allDay: { from: string; to: string }[];
	workouts: Set<string>;
};

function index(input: DayLoadInput): Index | null {
	const timeZone = input.timeZone ?? SCORE_TIME_ZONE;
	if (input.events.length === 0) return null;
	const timed = new Map<string, { start: number; end: number }[]>();
	const deadlines = new Set<string>();
	const allDay: Index["allDay"] = [];
	let since: string | null = null;
	for (const e of input.events) {
		const start = ms(e.startsAt);
		const end = Math.max(start, ms(e.endsAt));
		const day = local(start, timeZone).date;
		if (since === null || day < since) since = day;
		if (e.kind === "deadline") deadlines.add(day);
		else if (e.kind === "all_day") {
			// All-day ends are exclusive midnights; a zero-length one covers its start day.
			const last = local(Math.max(start, end - 1), timeZone).date;
			allDay.push({ from: day, to: last });
		} else {
			const list = timed.get(day) ?? [];
			list.push({ start, end });
			timed.set(day, list);
		}
	}
	const workouts = new Set(
		(input.workouts ?? []).map((w) => local(ms(w.startedAt), timeZone).date),
	);
	return {
		timeZone,
		since: since as string,
		timed,
		deadlines,
		allDay,
		workouts,
	};
}

function shapeOf(ix: Index, date: string): DayShape {
	const list = ix.timed.get(date) ?? [];
	const hours = list.reduce((sum, e) => sum + (e.end - e.start), 0) / 3_600_000;
	const first = list.length
		? Math.min(...list.map((e) => minutesFrom(date, e.start, ix.timeZone)))
		: null;
	const last = list.length
		? Math.max(...list.map((e) => minutesFrom(date, e.end, ix.timeZone)))
		: null;
	return {
		bookedHours: Math.round(hours * 10) / 10,
		events: list.length,
		firstStartMin: first,
		lastEndMin: last,
		firstStart: first === null ? null : clock(first),
		lastEnd: last === null ? null : clock(last),
		allDayEvents: ix.allDay.filter((a) => a.from <= date && date <= a.to)
			.length,
		deadlineSoon: ix.deadlines.has(date) || ix.deadlines.has(addDays(date, 1)),
		workout: ix.workouts.has(date),
	};
}

/** The baseline and the comparable days' booked hours. */
function baselineOf(
	ix: Index,
	date: string,
): { baseline: DayLoadBaseline; hours: number[] } | null {
	const weekday = weekdayIndex(date);
	const same: DayShape[] = [];
	const busy: DayShape[] = [];
	for (let i = 1; i <= DAY_LOAD_WINDOW_DAYS; i++) {
		const d = addDays(date, -i);
		if (d < ix.since) break;
		const s = shapeOf(ix, d);
		if (weekdayIndex(d) === weekday) same.push(s);
		if (s.events > 0) busy.push(s);
	}
	const byWeekday = same.length >= WEEKDAY_MIN_SAMPLES;
	const days = byWeekday ? same : busy;
	if (days.length < DAY_LOAD_MIN_DAYS) return null;
	const pick = (f: (s: DayShape) => number | null) =>
		days.map(f).filter((x): x is number => x !== null);
	const hours = pick((s) => s.bookedHours);
	return {
		hours,
		baseline: {
			basis: byWeekday ? "weekday" : "all_days",
			samples: days.length,
			bookedHours: spread(hours) as Spread,
			firstStartMin: spread(pick((s) => s.firstStartMin)),
			lastEndMin: spread(pick((s) => s.lastEndMin)),
			events: spread(pick((s) => s.events)) as Spread,
			deadlineShare: days.filter((s) => s.deadlineSoon).length / days.length,
		},
	};
}

function compare(
	day: DayShape,
	b: DayLoadBaseline,
	hours: number[],
): DayComparison {
	const end =
		day.lastEndMin !== null && b.lastEndMin
			? day.lastEndMin - b.lastEndMin.median
			: null;
	const start =
		day.firstStartMin !== null && b.firstStartMin
			? b.firstStartMin.median - day.firstStartMin
			: null;
	return {
		bookedHoursDelta:
			Math.round((day.bookedHours - b.bookedHours.median) * 10) / 10,
		bookedHoursPercentile:
			Math.round(percentile(hours, day.bookedHours) * 100) / 100,
		moreHoursThanDays: hours.filter((h) => h < day.bookedHours).length,
		lastEndDeltaMin: end === null ? null : Math.round(end),
		firstStartEarlierMin: start === null ? null : Math.round(start),
		eventsDelta: day.events - b.events.median,
		z: {
			bookedHours: z(day.bookedHours, b.bookedHours, DAY_LOAD_MIN_SPREAD_HOURS),
			lateEnd:
				day.lastEndMin !== null && b.lastEndMin
					? z(day.lastEndMin, b.lastEndMin, DAY_LOAD_MIN_SPREAD_MINUTES)
					: 0,
			// Earlier is heavier: measure the start mirrored.
			earlyStart:
				day.firstStartMin !== null && b.firstStartMin
					? z(
							-day.firstStartMin,
							{
								...b.firstStartMin,
								median: -b.firstStartMin.median,
							},
							DAY_LOAD_MIN_SPREAD_MINUTES,
						)
					: 0,
		},
	};
}

function heavinessOf(day: DayShape, b: DayLoadBaseline, c: DayComparison) {
	const w = DAY_LOAD_WEIGHTS;
	const load =
		w.bookedHours * c.z.bookedHours +
		w.lateEnd * c.z.lateEnd +
		w.earlyStart * c.z.earlyStart +
		(day.deadlineSoon ? w.deadline * (1 - b.deadlineShare) : 0);
	return Math.round((1 - Math.exp(-load)) * 100) / 100;
}

/** 2.5 → "2½ hours", 1 → "an hour", 0.5 → "half an hour" (to the half hour). */
export function hoursWords(hours: number): string {
	const h = Math.round(Math.abs(hours) * 2) / 2;
	if (h === 0.5) return "half an hour";
	if (h === 1) return "an hour";
	const whole = Math.floor(h);
	return `${whole}${h > whole ? "½" : ""} hours`;
}

const bookedWords = (hours: number) => {
	const h = Math.round(hours * 2) / 2;
	const whole = Math.floor(h);
	const text = whole === 0 && h > 0 ? "½" : `${whole}${h > whole ? "½" : ""}`;
	return `${text} ${h === 1 ? "hour" : "hours"} booked`;
};

const daysWord = (b: DayLoadBaseline, weekday: number) =>
	b.basis === "weekday" ? `${WEEKDAY_NAMES[weekday]}s` : "busy days";

function factsOf(
	date: string,
	day: DayShape,
	b: DayLoadBaseline | null,
	c: DayComparison | null,
): string[] {
	const out: string[] = [];
	if (day.events === 0) {
		out.push(
			b && b.bookedHours.median >= 1
				? `Nothing booked; you usually have ${hoursWords(b.bookedHours.median)}`
				: "Nothing booked",
		);
	} else {
		const until = `Booked until ${day.lastEnd}${(day.lastEndMin ?? 0) >= MIN_PER_DAY ? " (past midnight)" : ""}`;
		const d = c?.lastEndDeltaMin ?? null;
		if (d === null) out.push(until);
		else if (d >= 30)
			out.push(`${until}, ${hoursWords(d / 60)} later than you usually finish`);
		else if (d <= -30)
			out.push(
				`${until}, ${hoursWords(d / 60)} earlier than you usually finish`,
			);
		else out.push(`${until}, about when you usually finish`);

		const p = c?.bookedHoursPercentile ?? null;
		const booked = bookedWords(day.bookedHours);
		if (p === null || !b) out.push(booked);
		else if (c && c.z.bookedHours > 0 && p >= 0.75)
			out.push(
				`${booked}, more than on ${c.moreHoursThanDays} of your last ${b.samples} ${daysWord(b, weekdayIndex(date))} (usually ${hoursWords(b.bookedHours.median)})`,
			);
		else if (c && c.bookedHoursDelta <= -0.5 && p <= 0.25)
			out.push(
				`${booked}, a lighter day than usual (usually ${hoursWords(b.bookedHours.median)})`,
			);
		else out.push(`${booked}, about your usual`);

		const early = c?.firstStartEarlierMin ?? null;
		if (early !== null && early >= 45)
			out.push(
				`Started at ${day.firstStart}, ${hoursWords(early / 60)} earlier than usual`,
			);
	}
	if (day.deadlineSoon) out.push("A deadline due today or tomorrow");
	if (day.workout) out.push("A workout");
	if (!b) out.push("Too few days in your calendar to compare yet");
	return out;
}

/**
 * How demanding `input.date` was for this user against their own recent
 * days. Null without any calendar data, or for a day before the calendar
 * starts.
 */
export function dayLoad(input: DayLoadInput): DayLoad | null {
	const ix = index(input);
	if (!ix || input.date < ix.since) return null;
	const day = shapeOf(ix, input.date);
	const base = baselineOf(ix, input.date);
	const baseline = base?.baseline ?? null;
	let compared: DayComparison | null = null;
	let heaviness: number | null = null;
	let confidence = 0;
	if (base && baseline) {
		compared = compare(day, baseline, base.hours);
		heaviness = heavinessOf(day, baseline, compared);
		const full =
			baseline.basis === "weekday"
				? DAY_LOAD_FULL_WEEKDAY_DAYS
				: DAY_LOAD_FULL_ALL_DAYS;
		confidence = Math.round(Math.min(1, baseline.samples / full) * 100) / 100;
	}
	return {
		date: input.date,
		day,
		baseline,
		compared,
		heaviness,
		confidence,
		facts: factsOf(input.date, day, baseline, compared),
	};
}
