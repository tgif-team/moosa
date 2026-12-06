/**
 * What the user added in Your days (#268), read for learning: events they
 * added (`calendar_events` source "you"), purchases they typed in
 * (`transactions` source "manual") and sentences they told Moosa
 * (`day_told`). Counting is pure; loading is the database.
 */

import { db } from "@moosa/db";
import { localDay, shiftDay } from "../patterns/similar";

export type AddedEvent = { title: string; startsAt: Date };
export type AddedPurchase = {
	what: string;
	amount: number;
	currency: string;
	occurredAt: Date;
	category: string | null;
};
export type ToldLine = { date: string; words: string };

export type Added = {
	events: AddedEvent[];
	purchases: AddedPurchase[];
	told: ToldLine[];
};

export const ADDED_DAYS = 30;
export const WEEK_DAYS = 7;

/** "Gym ", "gym!" and "GYM" are the same thing added again. */
export const normaliseTitle = (title: string) =>
	title
		.normalize("NFKC")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

export type TitleGroup = {
	/** The title as the user wrote it most recently. */
	title: string;
	week: number;
	month: number;
	dates: string[];
};

/** Events the user added, grouped by title, most added this week first. */
export function groupAddedEvents(
	events: readonly AddedEvent[],
	today: string,
): TitleGroup[] {
	const weekFrom = shiftDay(today, -(WEEK_DAYS - 1));
	const monthFrom = shiftDay(today, -(ADDED_DAYS - 1));
	const groups = new Map<string, TitleGroup & { last: number }>();
	for (const e of events) {
		const date = localDay(e.startsAt);
		if (date < monthFrom || date > today) continue;
		const key = normaliseTitle(e.title);
		if (!key) continue;
		const g = groups.get(key) ?? {
			title: e.title.trim(),
			week: 0,
			month: 0,
			dates: [],
			last: 0,
		};
		g.month++;
		if (date >= weekFrom) g.week++;
		g.dates.push(date);
		if (e.startsAt.getTime() >= g.last) {
			g.last = e.startsAt.getTime();
			g.title = e.title.trim();
		}
		groups.set(key, g);
	}
	return [...groups.values()]
		.map(({ last: _, ...g }) => ({
			...g,
			dates: [...new Set(g.dates)].sort().reverse(),
		}))
		.sort(
			(a, b) =>
				b.week - a.week || b.month - a.month || a.title.localeCompare(b.title),
		);
}

export type PurchaseSum = {
	count: number;
	total: number;
	currency: string;
	dates: string[];
	/** Newest first. */
	whats: string[];
};

/** Purchases typed in by hand since `from` (inclusive), in their most used currency. */
export function sumAddedPurchases(
	purchases: readonly AddedPurchase[],
	from: string,
	today: string,
): PurchaseSum | null {
	const inside = purchases
		.map((p) => ({ p, date: localDay(p.occurredAt) }))
		.filter(({ date }) => date >= from && date <= today)
		.filter(({ p }) => p.amount > 0);
	const used = new Map<string, number>();
	for (const { p } of inside)
		used.set(p.currency, (used.get(p.currency) ?? 0) + 1);
	const currency = [...used].sort(
		(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
	)[0]?.[0];
	if (!currency) return null;
	const mine = inside
		.filter(({ p }) => p.currency === currency)
		.sort((a, b) => b.p.occurredAt.getTime() - a.p.occurredAt.getTime());
	return {
		count: mine.length,
		total: mine.reduce((s, { p }) => s + p.amount, 0),
		currency,
		dates: [...new Set(mine.map((m) => m.date))],
		whats: mine.map(({ p }) => p.what),
	};
}

/** The last 30 days of what the user added, and their latest told sentences. */
export async function loadAdded(
	userId: string,
	today: string,
	toldMax = 5,
): Promise<Added> {
	const from = shiftDay(today, -(ADDED_DAYS + 1));
	const since = new Date(`${from}T00:00:00Z`);
	const until = new Date(`${shiftDay(today, 2)}T00:00:00Z`);
	const [events, purchases, told] = await Promise.all([
		db.query.calendarEvents.findMany({
			columns: { title: true, startsAt: true },
			where: (e, { and, eq, gte, lt }) =>
				and(
					eq(e.userId, userId),
					eq(e.source, "you"),
					gte(e.startsAt, since),
					lt(e.startsAt, until),
				),
		}),
		db.query.transactions.findMany({
			columns: {
				merchantName: true,
				merchantRaw: true,
				amount: true,
				currency: true,
				occurredAt: true,
				category: true,
			},
			where: (t, { and, eq, gte, lt }) =>
				and(
					eq(t.userId, userId),
					eq(t.source, "manual"),
					gte(t.occurredAt, since),
					lt(t.occurredAt, until),
				),
		}),
		db.query.dayTold.findMany({
			columns: { date: true, words: true },
			where: (t, { eq }) => eq(t.userId, userId),
			orderBy: (t, { desc }) => [desc(t.date), desc(t.createdAt)],
			limit: toldMax,
		}),
	]);
	return {
		events,
		purchases: purchases.map((p) => ({
			what: p.merchantName ?? p.merchantRaw,
			amount: Number(p.amount),
			currency: p.currency,
			occurredAt: p.occurredAt,
			category: p.category,
		})),
		told,
	};
}
