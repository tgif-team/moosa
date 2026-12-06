// Dates for a period of money (#238): which earlier stretches count as
// "usual", and how the period is cut into bars. Pure functions.
import { PERIOD_DAY_BARS_MAX, type PeriodUnit } from "@moosa/shared";
import { addDays, daysBetween, daysInMonth, weekdayIndex } from "../score/util";

export type Span = { from: string; to: string };

/** Earlier stretches to compare with, per unit (docs: D5 in #238). */
export const USUAL_DAYS_BACK = 8;
export const USUAL_WEEKS_BACK = 8;
export const USUAL_MONTHS_BACK = 3;
export const USUAL_CUSTOM_BACK = 4;
/** Fewer comparable stretches than this and Moosa says it is still learning. */
export const USUAL_MIN_SAMPLES = 3;
/** A custom range longer than this has no usual: there is too little history. */
export const USUAL_CUSTOM_MAX_DAYS = 92;

/** The same day number `months` earlier, clipped to that month's end. */
export function shiftMonths(date: string, months: number): string {
	const [y, m, d] = date.split("-").map(Number) as [number, number, number];
	const total = y * 12 + (m - 1) - months;
	const year = Math.floor(total / 12);
	const month = (total % 12) + 1;
	const first = `${year}-${String(month).padStart(2, "0")}-01`;
	const day = Math.min(d, daysInMonth(first));
	return `${first.slice(0, 8)}${String(day).padStart(2, "0")}`;
}

/**
 * The earlier stretches of the same shape as `from`…`through` (the part of
 * the period that has happened). Newest first; none start before `dataStart`.
 */
export function comparableSpans(
	from: string,
	through: string,
	unit: PeriodUnit,
	dataStart: string | null,
): Span[] {
	if (dataStart === null) return [];
	const length = daysBetween(from, through) + 1;
	const out: Span[] = [];
	const push = (s: Span) => {
		if (s.from >= dataStart && s.to < from) out.push(s);
	};
	if (unit === "day" || unit === "week") {
		const n = unit === "day" ? USUAL_DAYS_BACK : USUAL_WEEKS_BACK;
		for (let k = 1; k <= n; k++)
			push({ from: addDays(from, -7 * k), to: addDays(through, -7 * k) });
	} else if (unit === "month") {
		for (let k = 1; k <= USUAL_MONTHS_BACK; k++) {
			const start = shiftMonths(from, k);
			const full = lastOfMonth(start);
			// A whole month against whole months; 1–6 December against 1–6 November.
			const end =
				through === lastOfMonth(through) ? full : addDays(start, length - 1);
			push({ from: start, to: earliest(end, full) });
		}
	} else if (length <= USUAL_CUSTOM_MAX_DAYS) {
		for (let k = 1; k <= USUAL_CUSTOM_BACK; k++)
			push({
				from: addDays(from, -length * k),
				to: addDays(through, -length * k),
			});
	}
	return out;
}

const lastOfMonth = (date: string) =>
	`${date.slice(0, 8)}${String(daysInMonth(date)).padStart(2, "0")}`;

/** Whole weeks just before `from`, newest first, for the scaled fallback. */
export function weeksBefore(from: string, dataStart: string | null): Span[] {
	if (dataStart === null) return [];
	const out: Span[] = [];
	for (let k = 1; k <= USUAL_WEEKS_BACK; k++) {
		const s = { from: addDays(from, -7 * k), to: addDays(from, -7 * k + 6) };
		if (s.from >= dataStart) out.push(s);
	}
	return out;
}

/** The words for what a usual is made of: "your last 8 Mondays". */
export function againstWords(
	unit: PeriodUnit,
	basis: "periods" | "weeks",
	samples: number,
	from: string,
): string {
	if (basis === "weeks") return `your last ${samples} weeks`;
	if (unit === "day")
		return `your last ${samples} ${WEEKDAYS[weekdayIndex(from)]}s`;
	if (unit === "week") return `your last ${samples} weeks`;
	if (unit === "month") return `your last ${samples} months`;
	return `the ${samples} stretches before`;
}

const WEEKDAYS = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];
const LETTERS = ["M", "T", "W", "T", "F", "S", "S"];

const shortDate = new Intl.DateTimeFormat("en-GB", {
	timeZone: "UTC",
	day: "numeric",
	month: "short",
});
export const shortDay = (date: string) =>
	shortDate.format(new Date(`${date}T12:00:00Z`));

export type BarSpan = Span & { label: string };

/** Days up to 31 days; beyond, weeks from Monday, cut to the period. */
export function barSpans(
	from: string,
	to: string,
): { unit: "day" | "week"; spans: BarSpan[] } {
	const length = daysBetween(from, to) + 1;
	if (length <= PERIOD_DAY_BARS_MAX) {
		const spans: BarSpan[] = [];
		for (let i = 0; i < length; i++) {
			const d = addDays(from, i);
			spans.push({
				from: d,
				to: d,
				label:
					length <= 7
						? (LETTERS[weekdayIndex(d)] as string)
						: String(Number(d.slice(8))),
			});
		}
		return { unit: "day", spans };
	}
	const spans: BarSpan[] = [];
	let start = from;
	while (start <= to) {
		const sunday = addDays(start, 6 - weekdayIndex(start));
		const end = sunday < to ? sunday : to;
		spans.push({ from: start, to: end, label: shortDay(start) });
		start = addDays(end, 1);
	}
	return { unit: "week", spans };
}

/** Linear-interpolated quantile of sorted numbers (q in 0…1). */
export function quantile(sorted: number[], q: number): number {
	if (sorted.length === 0) return 0;
	const pos = (sorted.length - 1) * q;
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	const a = sorted[lo] as number;
	const b = sorted[hi] as number;
	return a + (b - a) * (pos - lo);
}

export function spread(values: number[]) {
	const s = [...values].sort((a, b) => a - b);
	return {
		low: quantile(s, 0.25),
		median: quantile(s, 0.5),
		high: quantile(s, 0.75),
	};
}

/** The earlier of some dates (strings, so not Math.min). */
export const earliest = (...dates: string[]): string =>
	[...dates].sort()[0] as string;

export const within = (date: string, s: Span) => date >= s.from && date <= s.to;
