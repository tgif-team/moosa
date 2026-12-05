/**
 * What every Patterns detector reads the same way: the days looked at, the
 * purchases on them, and how a purchase becomes evidence. Pure.
 */

import type { Transaction } from "@moosa/shared";
import type { RawTransaction, RawWindow } from "../review/load";
import { median } from "../score/util";
import { LOOKBACK_DAYS, localDay, localMinutes, shiftDay } from "./similar";

export const HOUR_MINUTES = 60;
export const DAY_MINUTES = 1440;
/** Before 05:00 is still the same night, for the typical time. */
const NIGHT_ENDS = 5 * HOUR_MINUTES;

export type WindowPurchase = {
	row: RawTransaction;
	date: string;
	/** Local minutes after midnight; null when only the date is real. */
	minutes: number | null;
};

export type History = {
	today: string;
	/** Every spending row before today, oldest first. */
	spending: { row: RawTransaction; date: string }[];
	/**
	 * The days looked at, newest first: the LOOKBACK_DAYS before today, from
	 * the first purchase on record (a day before it says nothing).
	 */
	days: string[];
	/** Spending on `days`. */
	purchases: WindowPurchase[];
};

export function historyOf(raw: RawWindow, now: Date): History {
	const today = localDay(now);
	const spending = raw.transactions
		.filter((t) => Number(t.amount) > 0)
		.map((row) => ({ row, date: localDay(row.occurredAt) }))
		.filter((p) => p.date < today)
		.sort(
			(a, b) =>
				a.row.occurredAt.getTime() - b.row.occurredAt.getTime() ||
				a.row.id.localeCompare(b.row.id),
		);
	const first = spending[0]?.date;
	const windowStart = shiftDay(today, -LOOKBACK_DAYS);
	const days: string[] = [];
	for (let back = 1; back <= LOOKBACK_DAYS; back++) {
		const date = shiftDay(today, -back);
		if (!first || date < first) break;
		days.push(date);
	}
	const purchases = spending
		.filter((p) => p.date >= windowStart)
		.map(({ row, date }) => ({
			row,
			date,
			minutes: row.dateOnly ? null : localMinutes(row.occurredAt),
		}));
	return { today, spending, days, purchases };
}

export const toTransaction = (row: RawTransaction): Transaction => ({
	id: row.id,
	money: { amount: row.amount, currency: row.currency },
	merchantRaw: row.merchantRaw,
	merchantName: row.merchantName,
	category: row.category,
	occurredAt: row.occurredAt.toISOString(),
	source: row.source,
});

/** Median local time of the purchases, "HH:MM"; null with only dates. */
export function typicalTime(purchases: WindowPurchase[]): string | null {
	const minutes = purchases
		.map((p) => p.minutes)
		.filter((m): m is number => m !== null)
		.map((m) => (m < NIGHT_ENDS ? m + DAY_MINUTES : m));
	const mid = median(minutes);
	if (mid === null) return null;
	const m = Math.round(mid) % DAY_MINUTES;
	const two = (n: number) => String(n).padStart(2, "0");
	return `${two(Math.floor(m / HOUR_MINUTES))}:${two(m % HOUR_MINUTES)}`;
}

/** Probability of at least `k` hits in `n` tries, each with probability `p`. */
export function chanceOfAtLeast(k: number, n: number, p: number) {
	let term = (1 - p) ** n;
	let below = 0;
	if (p >= 1) return 1;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= ((n - i) / (i + 1)) * (p / (1 - p));
	}
	return Math.max(0, 1 - below);
}
