import type {
	Trip,
	TripBucket,
	TripKind,
	TripMonth,
	TripSummary,
} from "@moosa/shared";
import { shiftDate } from "./days-plan";
import { formatMoney, splitMoney } from "./display";
import { shortDay } from "./patterns";

// Trips and buckets (#269), in words. No React here, so all of it is tested
// (test/trips-copy.test.ts). Moosa never moves money: the bucket is a count.

/** A whole amount in the trip's currency: "99 000 Ft". */
export function tripMoney(n: number, currency: string): string {
	return formatMoney({ amount: String(n), currency });
}

/** "99 000" without its unit, for "Spent 57 000 of 99 000 Ft". */
function bare(n: number, currency: string): string {
	return splitMoney({ amount: String(n), currency }).value;
}

/** Days from `a` to `b` on the calendar. */
export function daysBetween(a: string, b: string): number {
	const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
	return Math.round((at(b) - at(a)) / 86_400_000);
}

/** "Fri 15 – Sun 17 Jan", "Fri 30 Jan – Sun 1 Feb", or "Fri 15 Jan". */
export function tripDates(from: string, to: string): string {
	if (from === to) return shortDay(from);
	const a = shortDay(from);
	const b = shortDay(to);
	const sameMonth = from.slice(0, 7) === to.slice(0, 7);
	return `${sameMonth ? a.replace(/ \S+$/, "") : a} – ${b}`;
}

/** "15 Jan": the day a bucket runs until. */
export function dayMonth(date: string): string {
	return shortDay(date).replace(/^\S+ /, "");
}

export function dayCount(days: number): string {
	return `${days} ${days === 1 ? "day" : "days"}`;
}

export function nightCount(nights: number): string {
	return `${nights} ${nights === 1 ? "night" : "nights"}`;
}

/** "Fri 15 – Sun 17 Jan · 3 days". */
export function tripSpan(t: Pick<TripSummary, "from" | "to" | "days">) {
	return `${tripDates(t.from, t.to)} · ${dayCount(t.days)}`;
}

/** "in 40 days", "tomorrow", "Day 2 of 3", "Ended". */
export function tripWhen(
	t: Pick<TripSummary, "phase" | "daysAway" | "from" | "days">,
	today: string,
): string {
	if (t.phase === "after") return "Ended";
	if (t.phase === "on") {
		const day = Math.min(t.days, Math.max(1, daysBetween(t.from, today) + 1));
		return `Day ${day} of ${t.days}`;
	}
	if (t.daysAway <= 1) return "Tomorrow";
	return `In ${t.daysAway} days`;
}

/** The bucket would take more than is left before payday (#269). */
export const offerTooBig = (month: { after: number } | null) =>
	month !== null && month.after < 0;

/** How a bucket is doing: "all there", "just started" (nothing in yet), "on track". */
export function bucketPace(b: TripBucket): string {
	if (b.putAside >= b.target) return "all there";
	if (b.putAside <= 0) return "just started";
	return b.onTrack ? "on track" : "a little behind";
}

/** "31 000 Ft put aside · on track". */
export function bucketLine(b: TripBucket, currency: string): string {
	return `${tripMoney(b.putAside, currency)} put aside · ${bucketPace(b)}`;
}

/** The label over a trip's big figure: it changes as the trip goes by. */
export function costLabel(phase: TripSummary["phase"]): string {
	if (phase === "after") return "It cost";
	if (phase === "on") return "Spent so far";
	return "Could cost about";
}

/** "Spent 57 000 of 99 000 Ft". */
export function spentLine(spent: number, forecast: number, currency: string) {
	return `Spent ${bare(spent, currency)} of ${tripMoney(forecast, currency)}`;
}

/** "Put aside 2 500 Ft a day until 15 Jan?" */
export function offerLine(perDay: number, from: string, currency: string) {
	return `Put aside ${tripMoney(perDay, currency)} a day until ${dayMonth(from)}?`;
}

/** What a bucket still asks of a day: "2 500 Ft a day until 15 Jan". */
export function paceLine(b: TripBucket, from: string, currency: string) {
	if (b.perDay === 0) return "The whole trip is put aside.";
	return `${tripMoney(b.perDay, currency)} a day until ${dayMonth(from)}`;
}

const untilWords = (m: Pick<TripMonth, "untilPayday">) =>
	m.untilPayday ? "until payday" : "until the month ends";

/**
 * "Safe to spend 4 100 → 1 600 Ft a day until payday". When the trip takes
 * more than is left, said kindly, with no alarm.
 */
export function monthLine(m: TripMonth, currency: string): string {
	if (m.after < 0)
		return `This would take more than is left ${m.untilPayday ? "before payday" : "before the month ends"}.`;
	return `Safe to spend ${bare(m.before, currency)} → ${tripMoney(m.after, currency)} a day ${untilWords(m)}`;
}

export function goalEffect(g: { words: string; onTrack: boolean }): string {
	return `${g.words} · ${g.onTrack ? "still on track" : "falls behind"}`;
}

/** "About 99 000 Ft". */
export function totalLine(forecast: number, currency: string): string {
	return `About ${tripMoney(forecast, currency)}`;
}

/** Forecast against actual: which line moved most, to set it in bold. */
export function biggestGap(actual: NonNullable<Trip["actual"]>): string | null {
	let key: string | null = null;
	let most = 0;
	for (const a of actual) {
		const gap = Math.abs(a.actual - a.forecast);
		if (gap > most) {
			most = gap;
			key = a.key;
		}
	}
	return key;
}

/** Share of the bar: 0..1, never NaN. */
export function share(part: number, whole: number): number {
	if (whole <= 0) return part > 0 ? 1 : 0;
	return Math.min(1, Math.max(0, part / whole));
}

export const KIND_ICON = {
	ski: "snowflake",
	city: "building.2",
	beach: "beach.umbrella",
	festival: "music.note",
	other: "suitcase",
} as const satisfies Record<TripKind, string>;

/** An ended trip keeps its card this long, so forecast against actual stays a tap away. */
export const LAST_TRIP_DAYS = 30;

/** The trips worth a card on Your days: upcoming and on, then one ended lately. */
export function daysTrips(trips: TripSummary[], today: string) {
	const coming = trips.filter((t) => t.phase !== "after").slice(0, 2);
	const last =
		trips.find(
			(t) => t.phase === "after" && daysBetween(t.to, today) <= LAST_TRIP_DAYS,
		) ?? null;
	return { coming, last };
}

/** The trip worth a card on Today: on now, or a week away at most. */
export function todayTrip(trips: TripSummary[]): TripSummary | null {
	return (
		trips.find(
			(t) => t.phase === "on" || (t.phase === "ahead" && t.daysAway <= 7),
		) ?? null
	);
}

/** To defaults to From + 2 days (a weekend away). */
export function defaultTo(from: string): string {
	return shiftDate(from, 2);
}

export const tripCopy = {
	add: "A trip or a few days away",
	addDetail: "What it could cost, and a bucket for it",
	titleLabel: "Where to",
	titlePlaceholder: "Skiing in Jasná",
	titleMissing: "Add a few words, like where you're going.",
	from: "From",
	to: "To",
	save: "Save the trip",
	saveFailed: "That didn't save. Check your connection and try again.",
	comingUp: "Coming up",
	lastTrip: "Last trip",
	cost: "What it could cost",
	costHint: "Tap a line to change it.",
	editTitle: "What will it cost?",
	editBody: "Your figure replaces Moosa's guess.",
	month: "What it does to your month",
	bucketNote: "Moosa keeps count. Your money stays where it is.",
	startBucket: "Start the bucket",
	/** When the bucket would take more than is left before payday. */
	startAnyway: "Start it anyway",
	makeItFit: "Or cut a line above to make it fit.",
	bucket: "The bucket",
	putAside: "I put some aside",
	putAsideTitle: "How much did you put aside?",
	putAsideBody: "Moosa adds it to the bucket.",
	part: (title: string) => `Part of ${title}?`,
	yes: "Yes",
	no: "No",
	spent: "Spent on the trip",
	notTrip: "Not the trip",
	notPart: (title: string) => `Not part of ${title}`,
	takenOut: (title: string) => `Taken out of ${title}`,
	undo: "Undo",
	noneYet: "Nothing yet. Purchases on the trip's days land here.",
	actual: "Forecast against actual",
	remove: "Remove trip",
	removeTitle: "Remove this trip?",
	removeBody: "The bucket goes too. Your purchases stay as they are.",
	cancel: "Cancel",
	gone: "This trip isn't here any more.",
	loadFailed:
		"Moosa couldn't load this trip. Check your connection and try again.",
} as const;
