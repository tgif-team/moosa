import type { Day, DayPlan, Money, PlanItem } from "@moosa/shared";
import { formatMoney, splitMoney } from "./display";
import { shortDay } from "./patterns";

// Planning a day (#268), in numbers and words. No React here, so all of it
// is tested (test/days-plan.test.ts).

/** `date` moved by `n` days, on the calendar (no time zones involved). */
export function shiftDate(date: string, n: number): string {
	const [y = 1970, m = 1, d = 1] = date.split("-").map(Number);
	return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** "Today", "Tomorrow", "Yesterday", or "Tue 8 Dec". */
export function dayName(date: string, today: string): string {
	if (date === today) return "Today";
	if (date === shiftDate(today, 1)) return "Tomorrow";
	if (date === shiftDate(today, -1)) return "Yesterday";
	return shortDay(date);
}

/** "tomorrow", "today", "Tue 8 Dec": inside a sentence. */
export function dayInSentence(date: string, today: string): string {
	const name = dayName(date, today);
	return name === "Tomorrow" || name === "Today" || name === "Yesterday"
		? name.toLowerCase()
		: name;
}

export type DayWhen = "ahead" | "today" | "past";

export function whenOf(date: string, today: string): DayWhen {
	return date > today ? "ahead" : date === today ? "today" : "past";
}

/** "14:30" from minutes after midnight (past midnight wraps). */
export function clockOf(min: number): string {
	const m = ((min % 1440) + 1440) % 1440;
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** Start times on offer when adding an event: every half hour, 6:00 to 23:30. */
export const START_TIMES: readonly number[] = Array.from(
	{ length: 36 },
	(_, i) => 6 * 60 + i * 30,
);

/** How long, as people say it. */
export const DURATIONS: readonly { min: number; label: string }[] = [
	{ min: 30, label: "30 min" },
	{ min: 60, label: "1 h" },
	{ min: 90, label: "1½ h" },
	{ min: 120, label: "2 h" },
	{ min: 180, label: "3 h" },
	{ min: 240, label: "4 h" },
];

/**
 * The start time an event form opens on: the next full hour after now on
 * today, 9:00 on another day; always one of START_TIMES.
 */
export function defaultStart(date: string, today: string, now: Date): number {
	if (date !== today) return 9 * 60;
	const next = (now.getHours() + 1) * 60;
	const first = START_TIMES[0] ?? 360;
	const last = START_TIMES[START_TIMES.length - 1] ?? 1410;
	return Math.min(last, Math.max(first, next));
}

/** The dates an event can be added to from the "+" sheet: a week back to a week ahead. */
export function eventDates(
	today: string,
	picked: string | null,
	ahead = 7,
): string[] {
	const dates = [today, shiftDate(today, 1), shiftDate(today, -1)];
	if (picked && !dates.includes(picked)) dates.push(picked);
	return dates.filter((d) => d <= shiftDate(today, ahead));
}

/** Whole units typed in a money field ("6 500" is 6500); null when empty. */
export function wholeUnits(text: string): number | null {
	const digits = text.replace(/\D/g, "");
	if (!digits) return null;
	return Math.min(10_000_000, Number(digits));
}

/** A money figure as typed back into a field: "6 500". */
export function unitsShown(n: number | null): string {
	if (n === null) return "";
	return splitMoney({ amount: String(n), currency: "HUF" }).value;
}

const amount = (m: Money) => Number(m.amount);

/**
 * How much of the day's room the plan takes, 0..1, and whether it fits.
 * No room known: null.
 */
export function roomShare(
	plan: Pick<DayPlan, "expected" | "room">,
): { share: number; fits: boolean; left: Money } | null {
	if (!plan.room) return null;
	const room = amount(plan.room.amount);
	const expected = amount(plan.expected);
	const left = Math.max(0, room - expected);
	return {
		share: room > 0 ? Math.min(1, expected / room) : 1,
		fits: expected <= room,
		left: { amount: String(left), currency: plan.room.amount.currency },
	};
}

/** The line under the day's expected total. */
export function roomLine(plan: Pick<DayPlan, "expected" | "room">): string {
	const share = roomShare(plan);
	if (!plan.room || !share)
		return "Moosa needs your balance or a budget to compare this with.";
	const what =
		plan.room.kind === "balance" ? "safe to spend" : "your budget for a day";
	return share.fits
		? `${formatMoney(share.left)} left of ${formatMoney(plan.room.amount)} ${what}.`
		: `${formatMoney({ amount: String(amount(plan.expected) - amount(plan.room.amount)), currency: plan.room.amount.currency })} over ${what}.`;
}

/** An item's time on the plan: "7:00–8:00", "All day" or "Any time". */
export function itemTime(item: Pick<PlanItem, "startMin" | "endMin">): string {
	if (item.startMin === null) return "Any time";
	if (item.startMin === 0 && (item.endMin ?? 0) >= 1440) return "All day";
	return `${clockOf(item.startMin)}–${clockOf(item.endMin ?? item.startMin)}`;
}

/** An item's time in the plan's narrow column: the start, and how long under it. */
export function itemClock(item: Pick<PlanItem, "startMin" | "endMin">): {
	start: string;
	length: string | null;
} {
	const whole = itemTime(item);
	if (item.startMin === null || whole === "All day")
		return { start: whole, length: null };
	const min = Math.max(0, (item.endMin ?? item.startMin) - item.startMin);
	if (!min) return { start: clockOf(item.startMin), length: null };
	// Halves, as people say it: 3 h 10 min reads "3 h".
	const length = min < 60 ? `${min} min` : hoursLabel(Math.round(min / 30) / 2);
	return { start: clockOf(item.startMin), length };
}

const hoursLabel = (h: number) => `${Math.floor(h)}${h % 1 ? "½" : ""} h`;

/** Within this much of the plan reads "As planned". */
const NEAR = 100;

/** How a real figure went against a planned one, in a few words. */
export function outcomeWords(planned: Money, real: Money): string {
	const diff = amount(real) - amount(planned);
	if (Math.abs(diff) < NEAR) return "As planned";
	const money = formatMoney({
		amount: String(Math.abs(diff)),
		currency: real.currency,
	});
	return diff < 0 ? `${money} under` : `${money} over`;
}

/** Past days: how the item went against its plan, in a few words. */
export function itemOutcome(item: PlanItem): string | null {
	return item.actual ? outcomeWords(item.expected, item.actual) : null;
}

/**
 * Past days: what was spent outside the items (the day's total less what
 * was spent around them), to set against the plan's rest.
 */
export function restActual(plan: DayPlan): Money | null {
	if (!plan.spent) return null;
	const items = plan.items.reduce(
		(sum, i) => sum + (i.actual ? amount(i.actual) : 0),
		0,
	);
	return {
		amount: String(Math.max(0, amount(plan.spent) - items)),
		currency: plan.spent.currency,
	};
}

/** The day's spending against its plan: "1 200 Ft under the plan". */
export function planOutcome(plan: DayPlan): string | null {
	if (!plan.set || !plan.spent) return null;
	const diff = amount(plan.spent) - amount(plan.expected);
	const cur = plan.spent.currency;
	if (Math.abs(diff) < 100) return "Right on the plan";
	return diff < 0
		? `${formatMoney({ amount: String(-diff), currency: cur })} under the plan`
		: `${formatMoney({ amount: String(diff), currency: cur })} over the plan`;
}

/**
 * The strip's bars for a day ahead or a planned day: how tall the plan's
 * outline stands, on the same 0..1 scale as the spent bars.
 */
export function planBars(days: readonly Day[]): Map<string, number> {
	const maxSpent = Math.max(
		1,
		...days.map((d) =>
			Math.max(Number(d.spent.amount), Number(d.plan?.expected.amount ?? 0)),
		),
	);
	const out = new Map<string, number>();
	for (const d of days)
		if (d.plan)
			out.set(d.date, Math.min(1, Number(d.plan.expected.amount) / maxSpent));
	return out;
}

/** The Today row (#268): today's plan before 17:00, tomorrow's from then on. */
export const PLAN_EVENING_HOUR = 17;

export function planRow(input: {
	hour: number;
	today: Day["plan"];
	tomorrow: Day["plan"];
}): { title: string; detail: string; tomorrow: boolean } {
	const evening = input.hour >= PLAN_EVENING_HOUR;
	if (!evening && input.today && input.today.items > 0)
		return {
			title: "Today's plan",
			detail: `${input.today.items} planned, about ${formatMoney(input.today.expected)}`,
			tomorrow: false,
		};
	if (input.tomorrow?.set)
		return {
			title: "Tomorrow's plan",
			detail: `${input.tomorrow.items} planned, about ${formatMoney(input.tomorrow.expected)}`,
			tomorrow: true,
		};
	return {
		title: "Plan tomorrow",
		detail:
			input.tomorrow && input.tomorrow.items > 0
				? `${input.tomorrow.items} in your calendar, about ${formatMoney(input.tomorrow.expected)}`
				: "See what it will cost before it starts",
		tomorrow: true,
	};
}
