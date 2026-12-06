// The pay cycle as a period (#267, D6): from the last payday to the day
// before the next. Pure, for the Money hero's default and its ‹ › steps.
import { addDays, type Period } from "./period-dates";

/** The same day `n` months on, kept inside a short month (31 Jan → 28 Feb). */
export function addMonths(date: string, n: number): string {
	const y = Number(date.slice(0, 4));
	const m = Number(date.slice(5, 7)) - 1 + n;
	const d = Number(date.slice(8, 10));
	const ny = y + Math.floor(m / 12);
	const nm = ((m % 12) + 12) % 12;
	const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
	return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

const localDay = (iso: string) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(
		new Date(iso),
	);

const span = (from: string, today: string): Period => {
	const end = addDays(addMonths(from, 1), -1);
	return { unit: "custom", from, to: end < today ? end : today };
};

/** The pay cycle running today, from the next payday Moosa expects. */
export function cycleOf(payday: string, today: string): Period {
	const next = localDay(payday);
	const last = addMonths(next, -1);
	return span(last > today ? addMonths(last, -1) : last, today);
}

/** Whether a period is a pay cycle (any one, not only this one). */
export function isCycle(
	p: Period,
	cycle: Period | null,
	payday: string | null | undefined,
): boolean {
	if (!cycle || !payday || p.unit !== "custom") return false;
	const day = localDay(payday).slice(8, 10);
	return p.from.slice(8, 10) === day || p.from === cycle.from;
}

export function shiftCycle(p: Period, dir: -1 | 1, today: string): Period {
	return span(addMonths(p.from, dir), today);
}
