// Which day a confirmed habit is about, so the Pause only quotes one that fits
// the day of the checkout (#188): "Tuesdays are your biggest fast food day"
// read at a Saturday checkout sounds wrong.
import { CALENDAR_TIME_ZONE, wallAt, weekdayOf } from "../calendar/time";
import { WEEKDAYS } from "./claims";

type Weekday = (typeof WEEKDAYS)[number];

const isWeekday = (s: string | undefined): s is Weekday =>
	(WEEKDAYS as readonly string[]).includes(s ?? "");

/**
 * The day a habit is tied to, read from its fact key: "weekday:tue",
 * "weekday:tue:fast_food", "ai:<shop>:<category>:tue" ("-" when unset), or
 * "weekend:more". Null for habits that hold on any day.
 */
export function habitDay(factKey: string): Weekday | "weekend" | null {
	const parts = factKey.split(":");
	if (parts[0] === "weekday") return isWeekday(parts[1]) ? parts[1] : null;
	if (parts[0] === "ai") {
		const day = parts.at(-1);
		return isWeekday(day) ? day : null;
	}
	if (parts[0] === "weekend") return "weekend";
	return null;
}

/** The weekday of `at` in Budapest. */
export const budapestWeekday = (at: Date): Weekday =>
	WEEKDAYS[weekdayOf(wallAt(at.getTime(), CALENDAR_TIME_ZONE))];

/** True when the habit holds on any day, or is about this very day. */
export function habitFitsDay(factKey: string, day: Weekday): boolean {
	const tied = habitDay(factKey);
	if (tied === null) return true;
	if (tied === "weekend") return day === "sat" || day === "sun";
	return tied === day;
}
