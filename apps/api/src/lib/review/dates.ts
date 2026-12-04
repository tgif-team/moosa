import { REVIEW_RANGE_MAX_DAYS } from "@moosa/shared";
import { addDays, daysBetween, localParts } from "../score/util";
import { REVIEW_TIME_ZONE } from "./load";

/** Today's local date in Europe/Budapest. */
export const todayIn = (now: Date) =>
	localParts(now.toISOString(), REVIEW_TIME_ZONE).date;

/** The day a review defaults to: yesterday in Europe/Budapest. */
export const defaultReviewDate = (now: Date) => addDays(todayIn(now), -1);

/**
 * Null when `date` can be reviewed, else the reason. Today is allowed (a
 * partial day, recomputed as purchases arrive); the future is not.
 */
export function reviewDateError(date: string, now: Date): string | null {
	if (date > todayIn(now)) return "date is in the future";
	return null;
}

export function rangeError(from: string, to: string, now: Date): string | null {
	if (from > to) return "from is after to";
	if (to > todayIn(now)) return "to is in the future";
	if (daysBetween(from, to) + 1 > REVIEW_RANGE_MAX_DAYS)
		return `at most ${REVIEW_RANGE_MAX_DAYS} days`;
	return null;
}
