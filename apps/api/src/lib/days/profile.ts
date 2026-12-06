/**
 * The user's weekdays in numbers (#239), for Ask Moosa: how much each weekday
 * usually has booked and what it usually costs, over the same days the
 * pattern detector reads. Counts only: no titles, no merchants. Pure.
 */

import { historyOf } from "../patterns/rows";
import { localDay, weekdayOf } from "../patterns/similar";
import type { RawWindow } from "../review/load";

const NAMES = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];
const HOUR = 3_600_000;

export type WeekdayLine = {
	weekday: string;
	/** How many of these weekdays the averages are over. */
	days: number;
	bookedHours: number;
	/** Average spend per day, in `currency`. */
	spent: string;
	currency: string;
	/** Days of this weekday with a timed event ending at 18:00 or later. */
	bookedPast6pm: number;
};

export function weekdayProfile(
	raw: RawWindow,
	now: Date,
	currency: string,
): WeekdayLine[] {
	const { days, purchases } = historyOf(raw, now);
	const hours = new Map<string, number>();
	const late = new Set<string>();
	for (const e of raw.events) {
		if (e.kind !== "class") continue;
		const day = localDay(e.startsAt);
		hours.set(
			day,
			(hours.get(day) ?? 0) +
				(e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
		);
		const end = new Intl.DateTimeFormat("en-GB", {
			timeZone: "Europe/Budapest",
			hour: "2-digit",
			hourCycle: "h23",
		}).format(e.endsAt);
		if (localDay(e.endsAt) !== day || Number(end) >= 18) late.add(day);
	}
	const spent = new Map<string, number>();
	for (const p of purchases)
		if (p.row.currency === currency)
			spent.set(p.date, (spent.get(p.date) ?? 0) + Number(p.row.amount));
	return NAMES.map((weekday, wd) => {
		const mine = days.filter((d) => weekdayOf(d) === wd);
		const n = mine.length || 1;
		const sum = (f: (d: string) => number) =>
			mine.reduce((a, d) => a + f(d), 0);
		return {
			weekday,
			days: mine.length,
			bookedHours: Math.round((sum((d) => hours.get(d) ?? 0) / n) * 10) / 10,
			spent: (sum((d) => spent.get(d) ?? 0) / n).toFixed(0),
			currency,
			bookedPast6pm: mine.filter((d) => late.has(d)).length,
		};
	}).filter((l) => l.days > 0);
}
