// All-time history with one shop or person (#317): every payment to them
// and, for a person, every payment from them, with totals, a typical amount
// and the last twelve months. Keyed the way "Who's this?" keys them
// (`keyOf` for purchases, `payerKey` for money in). The user's own screen:
// names are shown, and nothing here goes to an AI.
import { and, db, eq, moneyIn, transactions } from "@moosa/db";
import type { History, HistoryRow, Money } from "@moosa/shared";
import { keyOf, looksLikePerson, payerName } from "../categorise/names";
import { localDay } from "../import/values";
import { sharesOf, yourPart } from "./splits";
import { ownAnswers } from "./to-sort";

/** At most this many rows come back; the totals count all of them. */
export const HISTORY_ROWS = 200;
const MONTHS = 12;

const cents = (amount: string) => Math.round(Math.abs(Number(amount)) * 100);
const money = (c: number, currency: string): Money => ({
	amount: (c / 100).toFixed(2),
	currency,
});

/** The middle amount: what a payment to them usually is. */
export function median(values: number[]): number {
	if (!values.length) return 0;
	const s = [...values].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2
		? (s[mid] as number)
		: Math.round(((s[mid - 1] as number) + (s[mid] as number)) / 2);
}

/** "2026-12" and the eleven months before it, oldest first. */
export function lastMonths(today: string, n = MONTHS): string[] {
	let y = Number(today.slice(0, 4));
	let m = Number(today.slice(5, 7));
	const out: string[] = [];
	for (let i = 0; i < n; i++) {
		out.unshift(`${y}-${String(m).padStart(2, "0")}`);
		m -= 1;
		if (m === 0) {
			m = 12;
			y -= 1;
		}
	}
	return out;
}

type Entry = {
	id: string;
	direction: "out" | "in";
	title: string;
	cents: number;
	currency: string;
	at: Date;
	category: string | null;
	group: { id: string; name: string } | null;
};

/** Totals, months and rows from the entries; pure, for the tests. */
export function summarise(
	key: string,
	entries: Entry[],
	today: string,
	person: boolean,
): History {
	const sorted = [...entries].sort((a, b) => b.at.getTime() - a.at.getTime());
	const currency =
		[
			...sorted.reduce(
				(m, e) => m.set(e.currency, (m.get(e.currency) ?? 0) + 1),
				new Map<string, number>(),
			),
		].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "HUF";
	const side = (d: "out" | "in") => {
		const xs = sorted.filter(
			(e) => e.direction === d && e.currency === currency,
		);
		if (!xs.length) return null;
		return {
			total: money(
				xs.reduce((s, e) => s + e.cents, 0),
				currency,
			),
			count: xs.length,
			usual: money(median(xs.map((e) => e.cents)), currency),
		};
	};
	const months = lastMonths(today).map((month) => {
		const xs = sorted.filter(
			(e) => e.currency === currency && localDay(e.at).startsWith(month),
		);
		const sum = (d: "out" | "in") =>
			money(
				xs.filter((e) => e.direction === d).reduce((s, e) => s + e.cents, 0),
				currency,
			);
		return { month, out: sum("out"), in: sum("in") };
	});
	const rows: HistoryRow[] = sorted.slice(0, HISTORY_ROWS).map((e) => ({
		id: e.id,
		direction: e.direction,
		title: e.title,
		money: money(e.cents, e.currency),
		occurredAt: e.at.toISOString(),
		category: e.category,
		group: e.group,
	}));
	const oldest = sorted[sorted.length - 1];
	return {
		key,
		name: sorted[0]?.title ?? key,
		person,
		out: side("out"),
		in: side("in"),
		first: oldest ? oldest.at.toISOString() : null,
		months,
		rows,
	};
}

export async function historyFor(
	userId: string,
	key: string,
	today: string,
): Promise<History | null> {
	const [outs, ins, shares, own] = await Promise.all([
		db
			.select({
				id: transactions.id,
				amount: transactions.amount,
				currency: transactions.currency,
				merchantName: transactions.merchantName,
				merchantRaw: transactions.merchantRaw,
				category: transactions.category,
				occurredAt: transactions.occurredAt,
			})
			.from(transactions)
			.where(eq(transactions.userId, userId)),
		db
			.select({
				id: moneyIn.id,
				amount: moneyIn.amount,
				currency: moneyIn.currency,
				payerName: moneyIn.payerName,
				category: moneyIn.category,
				occurredAt: moneyIn.occurredAt,
			})
			.from(moneyIn)
			.where(and(eq(moneyIn.userId, userId), eq(moneyIn.payerKey, key))),
		sharesOf(userId),
		ownAnswers(userId),
	]);
	const mine = yourPart(
		outs.filter((r) => keyOf(r) === key),
		shares,
	);
	if (!mine.length && !ins.length) return null;
	const entries: Entry[] = [
		...mine.map((r) => ({
			id: r.id,
			direction: "out" as const,
			title: r.merchantName ?? r.merchantRaw,
			cents: cents(r.amount),
			currency: r.currency,
			at: r.occurredAt,
			category: r.category,
			group: own.get(r.id)?.group ?? null,
		})),
		...ins.map((r) => ({
			id: r.id,
			direction: "in" as const,
			title: r.payerName ? payerName(r.payerName) : "Money in",
			cents: cents(r.amount),
			currency: r.currency,
			at: r.occurredAt,
			category: r.category,
			group: null,
		})),
	];
	const name = entries[0]?.title ?? key;
	const person = looksLikePerson(name);
	return summarise(key, entries, today, person);
}
