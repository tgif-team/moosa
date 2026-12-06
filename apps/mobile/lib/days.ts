import type {
	Day,
	DayComparison,
	DayEvent,
	DayPurchase,
	Pattern,
} from "@moosa/shared";
import { formatMoney } from "./display";
import { shortDay } from "./patterns";

// "Your days" (#239), in numbers and words: where things sit on a day's
// timeline, how tall the strip's bars are, and what each line says. No React
// here, so all of it is tested (test/days.test.ts). Hooks are in days-data.

export const HOUR_PX = 34;
/** A purchase label is this tall; labels never overlap. */
export const PURCHASE_ROW_PX = 34;
/** The shortest event block that still holds its title. */
export const MIN_EVENT_PX = 30;
/** Dots closer than this would overlap; the first one stands for both. */
const DOT_GAP_PX = 9;

const DAY_MIN = 1440;

/** The day the screen opens on: the latest with anything in it. */
export function defaultDay(days: readonly Day[]): string | null {
	const busy = days.find(
		(d) => d.events.length || d.purchases.length || d.workouts.length,
	);
	return busy?.date ?? days[0]?.date ?? null;
}

/** The hours the timeline shows: 8:00 to 20:00 at least, widened to fit. */
export function timeRange(day: Day): { startMin: number; endMin: number } {
	const marks: number[] = [];
	for (const e of day.events)
		if (e.kind === "class") marks.push(e.startMin, e.endMin);
	for (const w of day.workouts)
		if (w.startMin !== null && w.endMin !== null)
			marks.push(w.startMin, w.endMin);
	for (const p of day.purchases) if (p.minutes !== null) marks.push(p.minutes);
	const lo = Math.min(8 * 60, ...marks);
	const hi = Math.max(20 * 60, ...marks.map((m) => Math.min(m, DAY_MIN)));
	return {
		startMin: Math.max(0, Math.floor(lo / 60) * 60),
		endMin: Math.min(DAY_MIN, Math.ceil(hi / 60) * 60),
	};
}

export const yOf = (min: number, startMin: number) =>
	((min - startMin) / 60) * HOUR_PX;

/** Hour labels every two hours, "08:00". */
export function hourMarks(range: { startMin: number; endMin: number }) {
	const out: { min: number; label: string }[] = [];
	for (let m = range.startMin; m <= range.endMin; m += 120)
		out.push({ min: m, label: m === DAY_MIN ? "24:00" : clock(m) });
	return out;
}

export function clock(min: number): string {
	const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN;
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export type PlacedEvent = {
	event: DayEvent;
	top: number;
	height: number;
	/** Side by side when two overlap: which lane, of how many. */
	lane: number;
	lanes: number;
};

/** Timed events as blocks, overlapping ones in lanes side by side. */
export function placeEvents(
	day: Day,
	range: { startMin: number; endMin: number },
): PlacedEvent[] {
	const timed = day.events
		.filter((e) => e.kind === "class")
		.sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
	const placed: PlacedEvent[] = [];
	// Groups of events that overlap one another share a lane count.
	let group: PlacedEvent[] = [];
	let groupEnd = -1;
	const laneEnds: number[] = [];
	const close = () => {
		const lanes = Math.max(1, ...group.map((p) => p.lane + 1));
		for (const p of group) p.lanes = lanes;
		group = [];
		laneEnds.length = 0;
	};
	for (const e of timed) {
		if (e.startMin >= groupEnd) close();
		const start = Math.max(e.startMin, range.startMin);
		const end = Math.min(e.endMin, range.endMin);
		let lane = laneEnds.findIndex((end) => end <= e.startMin);
		if (lane === -1) lane = laneEnds.length;
		laneEnds[lane] = e.endMin;
		const p: PlacedEvent = {
			event: e,
			top: yOf(start, range.startMin),
			height: Math.max(
				MIN_EVENT_PX,
				yOf(end, range.startMin) - yOf(start, range.startMin),
			),
			lane,
			lanes: 1,
		};
		group.push(p);
		placed.push(p);
		groupEnd = Math.max(groupEnd, e.endMin);
	}
	close();
	return placed;
}

export type PlacedPurchase = {
	purchase: DayPurchase;
	/** Where the dot sits: the purchase's own time. */
	dotTop: number;
	/** False when a dot just above already marks the same moment. */
	dot: boolean;
	/** Where the label sits: pushed down so labels never overlap. */
	labelTop: number;
};

/** Timed purchases at their minute; labels pushed apart, never above the dot. */
export function placePurchases(
	day: Day,
	range: { startMin: number; endMin: number },
): PlacedPurchase[] {
	let next = Number.NEGATIVE_INFINITY;
	let lastDot = Number.NEGATIVE_INFINITY;
	return day.purchases
		.filter((p) => p.minutes !== null)
		.map((purchase) => {
			const dotTop = yOf(purchase.minutes as number, range.startMin);
			const labelTop = Math.max(dotTop - PURCHASE_ROW_PX / 2, next);
			next = labelTop + PURCHASE_ROW_PX;
			const dot = dotTop - lastDot >= DOT_GAP_PX;
			if (dot) lastDot = dotTop;
			return { purchase, dotTop, labelTop, dot };
		});
}

/** The timeline's height: the range, and room for labels pushed past it. */
export function timelineHeight(
	range: { startMin: number; endMin: number },
	purchases: readonly PlacedPurchase[],
): number {
	const base = yOf(range.endMin, range.startMin);
	const last = purchases[purchases.length - 1];
	return Math.max(base, last ? last.labelTop + PURCHASE_ROW_PX : 0);
}

export const merchantOf = (p: DayPurchase) =>
	p.transaction.merchantName ?? p.transaction.merchantRaw;

/** The strip's bars, 0..1: hours booked above the line, money spent below. */
export function stripBars(days: readonly Day[]): {
	date: string;
	hours: number;
	spent: number;
}[] {
	const maxHours = Math.max(8, ...days.map((d) => d.bookedHours));
	const maxSpent = Math.max(1, ...days.map((d) => Number(d.spent.amount)));
	return days.map((d) => ({
		date: d.date,
		hours: Math.min(1, d.bookedHours / maxHours),
		spent: Math.min(1, Number(d.spent.amount) / maxSpent),
	}));
}

/** "T" for the strip, from the date alone. */
export function weekdayInitial(iso: string): string {
	return shortDay(iso).slice(0, 1);
}

export function dayNumber(iso: string): string {
	return String(Number(iso.slice(8, 10)));
}

/** "Today", "Yesterday", or "Tue 1 Dec". */
export function dayTitle(date: string, today: string): string {
	if (date === today) return "Today";
	const [y = 1970, m = 1, d = 1] = today.split("-").map(Number);
	const yesterday = new Date(Date.UTC(y, m - 1, d - 1))
		.toISOString()
		.slice(0, 10);
	return date === yesterday ? "Yesterday" : shortDay(date);
}

/** "8 h booked" or "2½ h": halves only, as people say it. */
export function hoursWords(hours: number): string {
	const halves = Math.round(hours * 2) / 2;
	const whole = Math.floor(halves);
	const half = halves - whole === 0.5;
	if (whole === 0 && half) return "½ h";
	return `${whole}${half ? "½" : ""} h`;
}

/** The day in one quiet line under the numbers. */
export function dayLine(day: Day): string {
	const parts: string[] = [];
	if (day.lastEnd) parts.push(`Booked until ${day.lastEnd}`);
	else if (!day.events.some((e) => e.kind === "class"))
		parts.push("Nothing booked");
	const due = day.events.filter((e) => e.due);
	if (due.length)
		parts.push(
			due.length === 1 ? "a deadline due" : `${due.length} deadlines due`,
		);
	if (day.workouts.length) parts.push("you trained");
	if (day.heaviness !== null && day.heaviness >= 0.5)
		parts.push("heavier than your usual");
	if (!parts.length) return "";
	const [first = "", ...rest] = parts;
	const tail = rest.length
		? rest.length === 1
			? ` and ${rest[0]}`
			: `, ${rest.slice(0, -1).join(", ")} and ${rest[rest.length - 1]}`
		: "";
	return `${first.charAt(0).toUpperCase()}${first.slice(1)}${tail}.`;
}

/** Which connections a pattern was found with, as words on its card. */
export function usesWords(p: Pick<Pattern, "uses">): string {
	const from = p.uses.map((u) =>
		u === "calendar" ? "your calendar" : "your training days",
	);
	return from.length
		? `Found with ${from.join(" and ")} and your purchases`
		: "Found in your purchases";
}

/** Busy and free days behind a comparison, in one line. */
export function comparisonBasis(
	c: Pick<DayComparison, "busy" | "free">,
): string {
	return `Based on ${c.busy.days} busy days and ${c.free.days} free days in the last 6 weeks.`;
}

/** The comparison's two sides as figures. */
export function comparisonSides(c: DayComparison) {
	const busy = { label: "Busy day", value: formatMoney(c.busy.perDay) };
	const free = { label: "Free day", value: formatMoney(c.free.perDay) };
	return c.higher === "busy" ? [busy, free] : [free, busy];
}

/** What "Not me" does, said before it is saved and next to Undo after. */
export const NOT_ME_MESSAGE =
	"Moosa will stop showing this pattern. Nothing else changes: your score and your other patterns stay as they are.";

/** The empty and early states of the screen. */
export function daysEmptyCopy(input: {
	calendar: boolean;
	learning: boolean;
	patterns: number;
	comparisons: number;
}): string | null {
	if (input.patterns || input.comparisons) return null;
	if (input.learning)
		return "Moosa needs about three weeks of purchases before it can link your days to your money. Your days fill in below as they come.";
	if (!input.calendar)
		return "Nothing links your days and your money yet. With your calendar connected, Moosa can compare busy days with free ones.";
	return "Nothing stands out yet. When the same kind of day keeps coming before the same spending, it shows up here, with the days behind it.";
}

export const timedCount = (day: Day) =>
	day.purchases.filter((p) => p.minutes !== null).length;
