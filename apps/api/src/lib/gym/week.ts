import type { GymAnswer, Money } from "@moosa/shared";
import { formatMoney } from "../money";
import { addDays, localParts, weekdayIndex } from "../score/util";

// The weekly gym question's clock and wording (#145, Péter's point 7). Pure.

export const GYM_TIME_ZONE = "Europe/Budapest";
/** Sunday, from 19:00 until 22:59 local time: late enough to sum up the week, not at night. */
export const ASK_WEEKDAY = 6;
export const ASK_FROM_HOUR = 19;
export const ASK_UNTIL_HOUR = 23;
/** Three "Not this week" answers in a row, then the cost line, once. */
export const COST_LINE_STREAK = 3;
/** An answer can be given for this week or the one before (a push opened on Monday). */
export const ANSWER_WEEKS_BACK = 1;

export const localDay = (now: Date) =>
	localParts(now.toISOString(), GYM_TIME_ZONE).date;

/** The Monday of the week `date` (YYYY-MM-DD) falls in. */
export const weekStartOf = (date: string) => addDays(date, -weekdayIndex(date));

/** The week the question is about: the one ending this Sunday, or the latest one. */
export const currentWeek = (now: Date) => weekStartOf(localDay(now));

/** Whether `now` is inside the Sunday evening window. */
export function isAskTime(now: Date): boolean {
	const { date, hour } = localParts(now.toISOString(), GYM_TIME_ZONE);
	return (
		weekdayIndex(date) === ASK_WEEKDAY &&
		hour >= ASK_FROM_HOUR &&
		hour < ASK_UNTIL_HOUR
	);
}

/** A Monday no later than this week and at most a week back; null otherwise. */
export function answerableWeek(
	week: string | undefined,
	now: Date,
): string | null {
	const latest = currentWeek(now);
	if (week === undefined) return latest;
	if (weekStartOf(week) !== week) return null;
	for (let i = 0; i <= ANSWER_WEEKS_BACK; i++)
		if (addDays(latest, -7 * i) === week) return week;
	return null;
}

/**
 * Whether the newest answers end in three "Not this week" in a row.
 * `answers` are the user's answered weeks, newest first.
 */
export function noneStreak(answers: GymAnswer[]): boolean {
	return (
		answers.length >= COST_LINE_STREAK &&
		answers.slice(0, COST_LINE_STREAK).every((a) => a === "none")
	);
}

/** Péter's wording, no guilt words. The amount keeps together on one line. */
export const costLine = (cost: Money) =>
	`Your membership is ${formatMoney(Number(cost.amount), cost.currency).replaceAll(" ", "\u00A0")} a month and you haven't been lately. Keep it, pause it, or keep going?`;
