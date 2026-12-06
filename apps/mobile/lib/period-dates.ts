// The periods of the money screen (#238): which days a day, week or month
// covers, the ‹ › steps, and their names. Pure, so it is tested without a
// phone. Dates are plain "YYYY-MM-DD" in Budapest, like the API's.
import {
	PERIOD_BACK_DAYS,
	PERIOD_MAX_DAYS,
	type PeriodUnit,
} from "@moosa/shared";

export type Period = { unit: PeriodUnit; from: string; to: string };

const DAY_MS = 86_400_000;
const utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const addDays = (d: string, n: number) =>
	new Date(utc(d) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) =>
	Math.round((utc(b) - utc(a)) / DAY_MS);
/** 0 = Monday … 6 = Sunday. */
export const weekday = (d: string) => (new Date(utc(d)).getUTCDay() + 6) % 7;
const lastOfMonth = (d: string) => {
	const [y, m] = d.split("-").map(Number) as [number, number];
	return `${d.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};
const shiftMonth = (first: string, n: number) => {
	const [y, m] = first.split("-").map(Number) as [number, number];
	const total = y * 12 + (m - 1) + n;
	return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
};

/** The day, week (Monday to Sunday) or month around `anchor`. */
export function periodOf(unit: PeriodUnit, anchor: string): Period {
	if (unit === "week") {
		const from = addDays(anchor, -weekday(anchor));
		return { unit, from, to: addDays(from, 6) };
	}
	if (unit === "month") {
		const from = `${anchor.slice(0, 8)}01`;
		return { unit, from, to: lastOfMonth(from) };
	}
	return { unit, from: anchor, to: anchor };
}

/** One step back (−1) or forward (+1); a custom range moves by its length. */
export function shiftPeriod(p: Period, dir: -1 | 1): Period {
	if (p.unit === "day") return periodOf("day", addDays(p.from, dir));
	if (p.unit === "week") return periodOf("week", addDays(p.from, 7 * dir));
	if (p.unit === "month") return periodOf("month", shiftMonth(p.from, dir));
	const length = daysBetween(p.from, p.to) + 1;
	return {
		unit: "custom",
		from: addDays(p.from, length * dir),
		to: addDays(p.to, length * dir),
	};
}

export const earliest = (today: string) => addDays(today, -PERIOD_BACK_DAYS);

export function canShift(p: Period, dir: -1 | 1, today: string): boolean {
	const next = shiftPeriod(p, dir);
	return dir === 1 ? next.from <= today : next.from >= earliest(today);
}

/** A custom range in order, inside what the API serves. */
export function customPeriod(a: string, b: string, today: string): Period {
	let [from, to] = a <= b ? [a, b] : [b, a];
	if (to > today) to = today;
	if (from < earliest(today)) from = earliest(today);
	if (daysBetween(from, to) + 1 > PERIOD_MAX_DAYS)
		from = addDays(to, -(PERIOD_MAX_DAYS - 1));
	return { unit: "custom", from, to };
}

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const dayNum = (d: string) => Number(d.slice(8));
const monthIx = (d: string) => Number(d.slice(5, 7)) - 1;
const yearOf = (d: string) => d.slice(0, 4);

/** "3 Nov", with the year when it isn't this one. */
export function shortDate(d: string, today: string): string {
	const s = `${dayNum(d)} ${SHORT[monthIx(d)]}`;
	return yearOf(d) === yearOf(today) ? s : `${s} ${yearOf(d)}`;
}

/** "3–9 Nov", "28 Oct – 3 Nov". */
export function rangeShort(from: string, to: string, today: string): string {
	if (from === to) return shortDate(from, today);
	if (from.slice(0, 7) === to.slice(0, 7))
		return `${dayNum(from)}–${shortDate(to, today)}`;
	return `${shortDate(from, today)} – ${shortDate(to, today)}`;
}

/** The big name of a period: "Today", "Last week", "November", "3 Nov – 2 Dec". */
export function periodTitle(p: Period, today: string): string {
	if (p.unit === "day") {
		const ago = daysBetween(p.from, today);
		if (ago === 0) return "Today";
		if (ago === 1) return "Yesterday";
		return `${WEEKDAYS[weekday(p.from)]} ${shortDate(p.from, today)}`;
	}
	if (p.unit === "week") {
		const thisWeek = periodOf("week", today).from;
		if (p.from === thisWeek) return "This week";
		if (p.from === addDays(thisWeek, -7)) return "Last week";
		return rangeShort(p.from, p.to, today);
	}
	if (p.unit === "month") {
		const name = MONTHS[monthIx(p.from)] as string;
		return yearOf(p.from) === yearOf(today)
			? name
			: `${name} ${yearOf(p.from)}`;
	}
	return rangeShort(p.from, p.to, today);
}

/** The small line under the title: the dates, and "so far" while it runs. */
export function periodDates(p: Period, today: string): string {
	const running = p.to > today && p.from <= today;
	const to = running ? today : p.to;
	if (p.unit === "day")
		return p.from === today
			? "So far today"
			: (FULL[WEEKDAYS[weekday(p.from)] as string] as string);
	const dates = rangeShort(p.from, to, today);
	return running ? `${dates}, so far` : dates;
}

const FULL: Record<string, string> = {
	Mon: "Monday",
	Tue: "Tuesday",
	Wed: "Wednesday",
	Thu: "Thursday",
	Fri: "Friday",
	Sat: "Saturday",
	Sun: "Sunday",
};

/** "Mon 3 Nov" for a day in a list. */
export function dayTitle(d: string, today: string): string {
	const ago = daysBetween(d, today);
	if (ago === 0) return "Today";
	if (ago === 1) return "Yesterday";
	return `${WEEKDAYS[weekday(d)]} ${shortDate(d, today)}`;
}

/** The six weeks shown for picking a custom range: Mondays first. */
export function monthGrid(monthFirst: string): (string | null)[] {
	const lead = weekday(monthFirst);
	const last = dayNum(lastOfMonth(monthFirst));
	const cells: (string | null)[] = Array.from({ length: lead }, () => null);
	for (let d = 1; d <= last; d++)
		cells.push(`${monthFirst.slice(0, 8)}${String(d).padStart(2, "0")}`);
	while (cells.length % 7) cells.push(null);
	return cells;
}

export const monthName = (first: string, today: string) =>
	yearOf(first) === yearOf(today)
		? (MONTHS[monthIx(first)] as string)
		: `${MONTHS[monthIx(first)]} ${yearOf(first)}`;

export const nextMonth = (first: string, n: number) => shiftMonth(first, n);

/** The query for `/money`: `{ unit, from, to }` as strings, for a link. */
export const moneyParams = (p: Period) => ({
	unit: p.unit,
	from: p.from,
	to: p.to,
});

/**
 * Where to send someone for a period of money: the Money tab at a day
 * (`date`), at a `period`, or at this week. For `router.navigate(...)`.
 */
export function moneyHref(at: { date?: string; period?: Period } = {}) {
	const target = at.period ?? (at.date ? periodOf("day", at.date) : null);
	return {
		pathname: "/money" as const,
		params: target ? moneyParams(target) : {},
	};
}

/** Reads `/money`'s params back, falling back to this week. */
export function periodFromParams(
	params: { unit?: string; from?: string; to?: string; date?: string },
	today: string,
): Period {
	const date = /^\d{4}-\d{2}-\d{2}$/;
	const unit = (["day", "week", "month", "custom"] as const).find(
		(u) => u === params.unit,
	);
	const from = params.from && date.test(params.from) ? params.from : null;
	const to = params.to && date.test(params.to) ? params.to : null;
	if (unit === "custom" && from && to) return customPeriod(from, to, today);
	const anchor =
		from && from <= today && from >= earliest(today) ? from : today;
	return periodOf(unit ?? "week", anchor);
}
