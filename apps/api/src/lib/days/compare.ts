/**
 * Busy days against free days (#239): what the user spends on days with a lot
 * booked, next to days with nothing booked. Pure, rules and counts only.
 *
 * A comparison is shown only when it holds up:
 * - the calendar covers the days compared (from its first to its last event
 *   in the window), so a day before the calendar was connected is never
 *   called "free";
 * - at least MIN_SIDE_DAYS days on each side;
 * - the higher side spends at least MIN_RATIO times the lower per day, and
 *   still ROBUST_RATIO times after dropping its single biggest day (one big
 *   purchase is not a pattern);
 * - the gap is worth saying (MIN_GAP per day).
 *
 * Fixed costs (rent, subscriptions) are left out: the day does not decide them.
 */

import type { DayComparison, Money } from "@moosa/shared";
import { formatMoney } from "../money";
import { historyOf, toTransaction } from "../patterns/rows";
import { localDay } from "../patterns/similar";
import { detectFixedCosts } from "../review/fixed-costs";
import type { RawWindow } from "../review/load";
import { toMoney } from "../score/util";

/** "Busy": at least this many hours of timed events. */
export const BUSY_HOURS = 4;
export const MIN_SIDE_DAYS = 5;
export const MIN_RATIO = 1.5;
export const ROBUST_RATIO = 1.3;
/** Smallest per-day gap worth a sentence, by currency; others use `default`. */
const MIN_GAP: Record<string, number> = { HUF: 800, default: 3 };
const TIME_ZONE = "Europe/Budapest";

/** Eating out and delivery: the spending a day most often decides. */
export const FOOD_OUT = new Set(["fast_food", "delivery", "restaurant"]);

const GROUP_WORDS: Record<DayComparison["group"], string> = {
	food: " on eating out and delivery",
	all: "",
};

const HOUR = 3_600_000;

/** Booked hours per local day, from timed ("class") events. */
function bookedHours(raw: RawWindow): Map<string, number> {
	const hours = new Map<string, number>();
	for (const e of raw.events) {
		if (e.kind !== "class") continue;
		const day = localDay(e.startsAt);
		hours.set(
			day,
			(hours.get(day) ?? 0) +
				(e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
		);
	}
	return hours;
}

const avg = (xs: number[]) =>
	xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

/** Average without the single biggest value. */
const avgWithoutTop = (xs: number[]) => {
	if (xs.length < 2) return 0;
	const sorted = [...xs].sort((a, b) => b - a);
	return avg(sorted.slice(1));
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/** "About" amounts: forints to the nearest hundred, as the app's weekly figures. */
const about = (value: number, currency: string) =>
	currency === "HUF" ? Math.round(value / 100) * 100 : value;

const amount = (m: Money) => formatMoney(Number(m.amount), m.currency);

/** "2.3×" never reads "2.0×". */
const times = (r: number) => `${Number.isInteger(r) ? r : r.toFixed(1)}×`;

export function comparisonSentence(
	c: Pick<DayComparison, "group" | "busy" | "free" | "ratio" | "higher">,
): string {
	const what = GROUP_WORDS[c.group];
	const busyWords = `days with ${BUSY_HOURS} or more hours booked`;
	const [hi, lo] = c.higher === "busy" ? [c.busy, c.free] : [c.free, c.busy];
	const lead =
		c.higher === "busy"
			? `On ${busyWords} you spend ${times(c.ratio)} as much${what} as on free days`
			: `On free days you spend ${times(c.ratio)} as much${what} as on ${busyWords}`;
	return `${lead}: about ${amount(hi.perDay)} a day against ${amount(lo.perDay)}.`;
}

export function compareDays(raw: RawWindow, now: Date): DayComparison[] {
	const { days, spending } = historyOf(raw, now);
	const calendarDays = raw.events
		.map((e) => localDay(e.startsAt))
		.filter((d) => days.includes(d))
		.sort();
	if (!calendarDays.length) return [];
	const first = calendarDays[0] as string;
	const last = calendarDays[calendarDays.length - 1] as string;
	const covered = days.filter((d) => d >= first && d <= last);

	const hours = bookedHours(raw);
	const busyDates = covered.filter((d) => (hours.get(d) ?? 0) >= BUSY_HOURS);
	const freeDates = covered.filter((d) => !hours.has(d));
	if (busyDates.length < MIN_SIDE_DAYS || freeDates.length < MIN_SIDE_DAYS)
		return [];

	const fixed = new Set(
		detectFixedCosts(
			spending.map((p) => toTransaction(p.row)),
			TIME_ZONE,
		),
	);
	const inWindow = spending.filter(
		(p) => covered.includes(p.date) && !fixed.has(p.row.id),
	);
	// One currency: amounts are never added across currencies.
	const used = new Map<string, number>();
	for (const p of inWindow)
		used.set(p.row.currency, (used.get(p.row.currency) ?? 0) + 1);
	const currency = [...used].sort(
		(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
	)[0]?.[0];
	if (!currency) return [];
	const minGap = MIN_GAP[currency] ?? (MIN_GAP.default as number);

	const out: DayComparison[] = [];
	for (const group of ["food", "all"] as const) {
		const counted = inWindow.filter(
			(p) =>
				p.row.currency === currency &&
				(group === "all" || FOOD_OUT.has(p.row.category ?? "")),
		);
		const perDate = new Map<string, number>();
		for (const p of counted)
			perDate.set(p.date, (perDate.get(p.date) ?? 0) + Number(p.row.amount));
		const busy = busyDates.map((d) => perDate.get(d) ?? 0);
		const free = freeDates.map((d) => perDate.get(d) ?? 0);
		const [busyAvg, freeAvg] = [avg(busy), avg(free)];
		const higher = busyAvg >= freeAvg ? "busy" : "free";
		const [hi, lo] = higher === "busy" ? [busy, free] : [free, busy];
		const [hiAvg, loAvg] = [avg(hi), avg(lo)];
		if (hiAvg - loAvg < minGap) continue;
		const ratio = loAvg > 0 ? hiAvg / loAvg : Number.POSITIVE_INFINITY;
		if (ratio < MIN_RATIO) continue;
		const robust = avgWithoutTop(hi);
		if (loAvg > 0 ? robust / loAvg < ROBUST_RATIO : robust - loAvg < minGap)
			continue;
		// "spent nothing at all" days on the low side make an infinite ratio.
		if (!Number.isFinite(ratio)) continue;
		const c: Omit<DayComparison, "sentence"> = {
			id: `busy_free:${group}`,
			group,
			busy: {
				days: busyDates.length,
				perDay: toMoney(about(busyAvg, currency), currency),
				dates: [...busyDates].sort().reverse(),
			},
			free: {
				days: freeDates.length,
				perDay: toMoney(about(freeAvg, currency), currency),
				dates: [...freeDates].sort().reverse(),
			},
			ratio: round1(ratio),
			higher,
		};
		out.push({ ...c, sentence: comparisonSentence(c) });
	}
	// The food line says more than the total when both hold.
	return out;
}
