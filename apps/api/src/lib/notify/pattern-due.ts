/**
 * Which recognised patterns are about to repeat, so a heads-up is due now
 * (docs/NOTIFICATIONS.md, "Push 2"). Pure. "Today" and "long" mean what they
 * mean to the detector that found the pattern: `detect.ts` for the
 * situational ones, `care.ts` for the care ones.
 */

import type { Pattern } from "@moosa/shared";
import { LONG_GAP_HOURS, lateDays, workoutEnds } from "../patterns/detect";
import {
	localDay,
	localMinutes,
	longDays,
	shiftDay,
	TIME_ZONE,
	weekdayOf,
} from "../patterns/similar";
import type { RawWindow } from "../review/load";
import { dayLoad } from "../score/day-load";
import { type HardDayKind, hardDayKinds } from "../score/hard-day";

/** How long before the usual time the heads-up may go; two ticks fit. */
export const LEAD_MIN = 30;
/** How often the clock looks; a window at 08:00 is at least this long. */
const TICK_MIN = 15;
/** No usual time: day-based situations are announced in the morning. */
export const MORNING_AT = 10 * 60;
/** Nothing from 22:00 to 08:00 local. */
export const QUIET_FROM = 22 * 60;
export const QUIET_UNTIL = 8 * 60;

/**
 * Where the bands of `lib/context.ts` start. "morning" starts at 05:00, in
 * quiet hours, so it waits for 08:00; "night" (22:00) is never announced.
 */
const BAND_START = {
	morning: QUIET_UNTIL,
	afternoon: 12 * 60,
	evening: 17 * 60,
	night: 22 * 60,
};

// The same list as `lib/context.ts` and `detect.ts`.
const FOOD = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"canteen",
]);

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export type DayData = Pick<RawWindow, "transactions" | "events" | "workouts">;

export const isQuietTime = (now: Date) => {
	const minute = localMinutes(now);
	return minute < QUIET_UNTIL || minute >= QUIET_FROM;
};

/** Whether today is a case of the pattern's situation. */
export function appliesToday(
	pattern: Pick<Pattern, "situation" | "care">,
	data: DayData,
	now: Date,
): boolean {
	const today = localDay(now);
	const { kind, weekday } = pattern.situation;
	// Care patterns about hard days measure them against the user's own usual
	// days (`defaultHardDays`), where a deadline's eve counts too.
	let hard: Set<HardDayKind> | null = null;
	if (pattern.care?.kind === "hard_day")
		hard = hardDayKinds(
			dayLoad({ date: today, events: data.events, timeZone: TIME_ZONE }),
		);
	const long = () =>
		hard ? hard.has("long") : longDays(data.events).has(today);
	const sameWeekday = () => WEEKDAYS[weekdayOf(today)] === weekday;

	switch (kind) {
		case "weekday":
			return sameWeekday() && !long();
		case "long_weekday":
			return sameWeekday() && long();
		case "long_day":
			return long();
		case "deadline":
			return hard
				? hard.has("deadline")
				: data.events.some(
						(e) => e.kind === "deadline" && localDay(e.startsAt) === today,
					);
		case "gym_day":
			return data.workouts.some((w) => localDay(w.startedAt) === today);
		case "late_day":
			return lateDays(data.events).has(today);
		case "before_deadline":
			return data.events.some(
				(e) =>
					e.kind === "deadline" && localDay(e.startsAt) === shiftDay(today, 1),
			);
		case "after_workout":
			return workoutEnds(data.workouts).has(today);
		case "time_of_day":
		case "long_since_food":
			// Every day; the send time decides.
			return true;
	}
}

/** The minute today's long gap since the last food purchase opens, or null. */
function gapOpensAt(data: DayData, now: Date): number | null {
	const today = localDay(now);
	const food = data.transactions.filter(
		(t) =>
			Number(t.amount) > 0 &&
			FOOD.has(t.category ?? "") &&
			localDay(t.occurredAt) === today,
	);
	// A date-only purchase says nothing about the hours since.
	if (!food.length || food.some((t) => t.dateOnly)) return null;
	const last = Math.max(...food.map((t) => localMinutes(t.occurredAt)));
	return last + LONG_GAP_HOURS * 60;
}

const minutesOf = (time: string) => {
	const [h = 0, m = 0] = time.split(":").map(Number);
	return h * 60 + m;
};

/** First and last local minute the heads-up may be sent today, or null. */
export function sendWindow(
	pattern: Pick<Pattern, "situation" | "typicalTime">,
	data: DayData,
	now: Date,
): [number, number] | null {
	const { kind, timeOfDay } = pattern.situation;
	if (kind === "long_since_food") {
		const open = gapOpensAt(data, now);
		return open === null ? null : [open, open + LEAD_MIN];
	}
	if (pattern.typicalTime) {
		const usual = minutesOf(pattern.typicalTime);
		// Late or early habits are announced just inside the waking hours, not
		// lost to the quiet ones.
		return [
			Math.min(usual - LEAD_MIN, QUIET_FROM - LEAD_MIN),
			Math.min(
				usual >= QUIET_UNTIL ? Math.max(usual, QUIET_UNTIL + TICK_MIN) : usual,
				QUIET_FROM - 1,
			),
		];
	}
	const start =
		kind === "time_of_day" && timeOfDay ? BAND_START[timeOfDay] : MORNING_AT;
	return [start, start + LEAD_MIN];
}

const boughtToday = (category: string, data: DayData, now: Date) => {
	const today = localDay(now);
	return data.transactions.some(
		(t) =>
			Number(t.amount) > 0 &&
			t.category === category &&
			localDay(t.occurredAt) === today,
	);
};

/**
 * The patterns to announce at `now`, in the order given. Every pattern counts,
 * answered or not, except those marked "fine for me" and, with `fine`, the
 * other patterns of such a category.
 */
export function patternsDue<
	P extends Pick<
		Pattern,
		"situation" | "category" | "typicalTime" | "care" | "verdict"
	>,
>(input: {
	patterns: P[];
	data: DayData;
	now: Date;
	fine?: ReadonlySet<string>;
}): P[] {
	const { data, now, fine } = input;
	if (isQuietTime(now)) return [];
	const minute = localMinutes(now);
	return input.patterns.filter((p) => {
		if (p.verdict === "fine" || fine?.has(p.category)) return false;
		if (!appliesToday(p, data, now)) return false;
		const window = sendWindow(p, data, now);
		if (!window || minute < window[0] || minute > window[1]) return false;
		return !boughtToday(p.category, data, now);
	});
}
