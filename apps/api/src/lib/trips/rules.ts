/**
 * A trip's money (#269), pure: the bucket's pace, what the trip does to
 * safe to spend per day (#270), and which purchases count on it (D3).
 * Amounts are whole units of the trip's currency unless named cents.
 */

import type { TripLineKey, TripPhase } from "@moosa/shared";
import { daysUntil } from "../balance/math";
import { lineFor } from "./forecast";

/** Whole days between two dates; negative when `to` is before `from`. */
export const dayGap = (from: string, to: string) =>
	Math.round(
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
			86_400_000,
	);

export function phaseOf(today: string, from: string, to: string): TripPhase {
	if (today < from) return "ahead";
	return today <= to ? "on" : "after";
}

/** A day's amount for a bucket, rounded up to 100 Ft (or 1 unit elsewhere). */
export function perDayUp(
	total: number,
	days: number,
	currency: string,
): number {
	const step = currency === "HUF" ? 100 : 1;
	if (total <= 0) return 0;
	return Math.ceil(total / Math.max(1, days) / step) * step;
}

/** "Put aside X a day until then?": the forecast spread over the days left. */
export function offerPerDay(
	forecast: number,
	today: string,
	from: string,
	currency: string,
): number | null {
	if (today >= from || forecast <= 0) return null;
	return perDayUp(forecast, dayGap(today, from), currency);
}

/**
 * The bucket today: what a day still needs to reach the target by the first
 * day, and whether what is put aside keeps up with the days since it began.
 */
export function bucketPace(input: {
	target: number;
	putAside: number;
	today: string;
	started: string;
	from: string;
	currency: string;
}): { perDay: number; onTrack: boolean } {
	const { target, putAside, today, started, from, currency } = input;
	const left = Math.max(0, target - putAside);
	if (today >= from) return { perDay: 0, onTrack: left === 0 };
	const perDay = perDayUp(left, dayGap(today, from), currency);
	const total = Math.max(1, dayGap(started, from));
	const gone = Math.min(total, Math.max(0, dayGap(started, today)));
	// Expected by today, with a day's grace: the first day needs nothing yet.
	const expected = (target * Math.max(0, gone - 1)) / total;
	return { perDay, onTrack: putAside >= expected };
}

/**
 * What a saving goal takes from safe to spend, the same way #270's
 * `savingFor` counts it: the target spread to its date, for the days left
 * before payday. In cents.
 */
export function setAsideCents(
	targetCents: number,
	today: string,
	by: string,
	days: number,
): number {
	if (by <= today) return 0;
	const perDay = targetCents / daysUntil(today, by);
	return Math.round(perDay * Math.min(days, daysUntil(today, by)));
}

/** Safe to spend per day in whole units, rounded down as #270 does: never more than there is. */
export const perDayOf = (leftCents: number, days: number) =>
	Math.floor(leftCents / Math.max(1, days) / 100);

export type Purchase = {
	id: string;
	title: string;
	/** Whole units, money out. */
	amount: number;
	category: string | null;
	/** Local day, "YYYY-MM-DD". */
	day: string;
	occurredAt: string;
	fixedCost: boolean;
};

/** Never part of a trip on their own: bills and moving money around. */
const NEVER = new Set([
	"rent",
	"utilities",
	"phone",
	"insurance",
	"subscription",
	"transfer",
	"saved",
]);

/** Booked ahead: a ticket, a stay or a pass before the trip, worth asking about. */
const BOOKING_MIN_HUF = 3_000;
const BOOKING_DAYS = 60;

export type Matched = Purchase & { line: TripLineKey; auto: boolean };

/**
 * Purchases on the trip: those on its days (bills and transfers left out)
 * unless the user said "Not the trip", plus any they said were part of it.
 * Asks: bookings before it that look like a forecast line, not answered yet.
 */
export function matchTrip(input: {
	from: string;
	to: string;
	keys: readonly TripLineKey[];
	currency: string;
	purchases: readonly Purchase[];
	answers: ReadonlyMap<string, "in" | "out">;
	/** The user's other trips: their days, and purchases said to be part of them. */
	others?: {
		spans: { from: string; to: string }[];
		taken: ReadonlySet<string>;
	};
}): { purchases: Matched[]; asks: Matched[] } {
	const { from, to, keys, purchases, answers } = input;
	const minBooking = input.currency === "HUF" ? BOOKING_MIN_HUF : 10;
	const askFrom = addDaysTo(from, -BOOKING_DAYS);
	const on: Matched[] = [];
	const asks: Matched[] = [];
	for (const p of purchases) {
		const answer = answers.get(p.id);
		if (answer === "out") continue;
		const line = lineFor(p, keys);
		if (answer === "in") {
			on.push({ ...p, line, auto: false });
			continue;
		}
		const during = p.day >= from && p.day <= to;
		if (during) {
			if (NEVER.has(p.category ?? "") || p.fixedCost) continue;
			on.push({ ...p, line, auto: true });
			continue;
		}
		const elsewhere =
			input.others?.taken.has(p.id) ||
			input.others?.spans.some((o) => p.day >= o.from && p.day <= o.to);
		if (
			!elsewhere &&
			p.day < from &&
			p.day >= askFrom &&
			p.amount >= minBooking &&
			!NEVER.has(p.category ?? "") &&
			!p.fixedCost &&
			(line === "stay" ||
				line === "pass" ||
				line === "ticket" ||
				line === "travel") &&
			looksBooked(p, line)
		)
			asks.push({ ...p, line, auto: false });
	}
	const byTime = (a: Matched, b: Matched) =>
		a.occurredAt.localeCompare(b.occurredAt);
	return { purchases: on.sort(byTime), asks: asks.sort(byTime).reverse() };
}

/** A travel purchase only counts as booked ahead when it is a real ticket, not the tram. */
function looksBooked(p: Purchase, line: TripLineKey): boolean {
	if (line !== "travel") return true;
	return /\b(mav|volan|flixbus|regiojet|wizz|ryanair|railjet|obb|airline|airport|repuloter|jegy|ticket)\b/.test(
		p.title
			.normalize("NFD")
			.replace(/\p{Diacritic}/gu, "")
			.toLowerCase(),
	);
}

export function addDaysTo(date: string, n: number): string {
	const d = new Date(`${date}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}
