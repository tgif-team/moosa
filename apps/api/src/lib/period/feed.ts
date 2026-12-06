// The Money feed (#267): every purchase and every payment in, as one thread,
// with the balance right after each (#270). The user's own screen: names are
// shown, and nothing from this file goes to an AI.
import {
	and,
	bankEntries,
	db,
	eq,
	inArray,
	moneyIn,
	purchaseContext,
	sql,
	transactions,
} from "@moosa/db";
import {
	categoryLabel,
	type FeedDay,
	type FeedDetail,
	type FeedFilter,
	type FeedItem,
	type FeedMonth,
	type FeedSearch,
	INCOME_LABELS,
	PERIOD_BACK_DAYS,
} from "@moosa/shared";
import { convert, newestFirst, toCents } from "../balance/math";
import { type Live, liveBalance, signed } from "../balance/store";
import { fold } from "../import/normalise";
import { TIME_ZONE } from "../import/values";
import { labelsOf, setLabel } from "../money/store";
import { addDays } from "../score/util";
import { IMPULSE } from "./compute";
import {
	loadDays,
	loadIns,
	loadLooks,
	loadSaid,
	loadTxs,
	sortUnsorted,
} from "./load";
import { initialsOf, logoOf } from "./logos";

/** How many of the month's largest purchases "Biggest" shows. */
const BIGGEST = 10;
const SEARCH_MAX = 80;

type Raw = FeedItem & { cents: number };

/**
 * The bank's own balance after each entry (#307), by transaction or money-in
 * id. Only when the live balance is one bank account's: with several, one
 * account's figure isn't the total.
 */
async function bankAfters(
	live: Live | null,
	ids: string[],
): Promise<Map<string, number>> {
	const out = new Map<string, number>();
	const account = live?.accountIds.length === 1 ? live.accountIds[0] : null;
	if (!account || !ids.length) return out;
	const [outs, ins] = await Promise.all([
		db
			.select({
				id: bankEntries.transactionId,
				after: bankEntries.balanceAfter,
			})
			.from(bankEntries)
			.where(
				and(
					eq(bankEntries.accountId, account),
					inArray(bankEntries.transactionId, ids),
					sql`${bankEntries.balanceAfter} is not null`,
				),
			),
		db
			.select({ id: moneyIn.id, after: moneyIn.balanceAfter })
			.from(moneyIn)
			.where(
				and(
					eq(moneyIn.accountId, account),
					inArray(moneyIn.id, ids),
					sql`${moneyIn.balanceAfter} is not null`,
				),
			),
	]);
	for (const r of [...outs, ...ins])
		if (r.after !== null) out.set(r.id, toCents(r.after));
	return out;
}

const money = (amount: number, currency: string) => ({
	amount: Math.abs(amount).toFixed(2),
	currency,
});

const monthEnd = (month: string) => {
	const y = Number(month.slice(0, 4));
	const m = Number(month.slice(5, 7));
	const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
	return `${month}-${String(last).padStart(2, "0")}`;
};

/** Everything from `from` to today, newest first, each with its balance after. */
async function itemsSince(
	userId: string,
	from: string,
	today: string,
	live: Live | null,
): Promise<Raw[]> {
	const [txs, ins, looks] = await Promise.all([
		loadTxs(userId, from, today),
		loadIns(userId, from, today),
		loadLooks(userId),
	]);
	await sortUnsorted(userId, txs);
	const said = await loadSaid(
		userId,
		txs.map((t) => t.id),
	);
	const out: Raw[] = [
		...txs.map((t): Raw => {
			const kind = said.get(t.id) ?? null;
			return {
				id: t.id,
				kind: "out",
				title: t.title,
				detail: t.category ? categoryLabel(t.category) : null,
				category: t.category,
				money: money(t.amount, t.currency),
				cents: -Math.abs(toCents(t.amount)),
				date: t.date,
				time: t.time,
				occurredAt: t.occurredAt.toISOString(),
				logo: t.person ? null : logoOf(t.title),
				initials: initialsOf(t.title),
				person: t.person,
				fixed: t.fixed,
				unplanned:
					!t.fixed && ((kind !== null && IMPULSE.has(kind)) || looks.has(t.id)),
				said: kind,
				cash: t.cash ?? false,
				balanceAfter: null,
				key: /^[a-z0-9]{1,80}$/.test(t.key) ? t.key : null,
			};
		}),
		...ins.map((i): Raw => {
			const label = i.category ? (INCOME_LABELS[i.category] ?? null) : null;
			const title = i.payer ?? label ?? "Money in";
			return {
				id: i.id,
				kind: "in",
				title,
				detail: i.payer ? label : null,
				category: i.category,
				money: money(i.amount, i.currency),
				cents: Math.abs(toCents(i.amount)),
				date: i.date,
				time: i.time,
				occurredAt: i.occurredAt.toISOString(),
				logo: i.person ? null : logoOf(title),
				initials: initialsOf(title),
				person: i.person,
				fixed: false,
				unplanned: false,
				said: null,
				cash: false,
				balanceAfter: null,
				key: /^[a-z0-9]{1,80}$/.test(i.key) ? i.key : null,
			};
		}),
	];
	const withDates = out.map((r) => ({ ...r, at: new Date(r.occurredAt) }));
	withDates.sort((a, b) =>
		newestFirst(
			{ occurredAt: a.at, cents: a.cents, id: a.id },
			{ occurredAt: b.at, cents: b.cents, id: b.id },
		),
	);
	if (!live) return withDates.map(({ at: _, ...r }) => r);
	const told = await bankAfters(
		live,
		withDates.map((r) => r.id),
	);
	// Walk back from the balance now: each item's "after" is the running value.
	// Where the bank said what was left after an entry, its number wins, and
	// the walk goes on from there (#307).
	let running = live.cents;
	return withDates.map(({ at: _, ...r }) => {
		if (r.cash) return r;
		const bank = told.get(r.id);
		if (bank !== undefined) running = bank;
		const after = signed(running, live.currency);
		const c = convert(r.cents, r.money.currency, live.currency, live.rate);
		if (c !== null) running -= c;
		return { ...r, balanceAfter: after };
	});
}

/** Items (newest first) into days, each with its net and end-of-day balance. */
export function toDays(items: Raw[], currency: string): FeedDay[] {
	const days: FeedDay[] = [];
	for (const item of items) {
		let day = days[days.length - 1];
		if (!day || day.date !== item.date) {
			day = {
				date: item.date,
				net: signed(0, currency),
				balance: null,
				items: [],
			};
			days.push(day);
		}
		if (!day.balance && item.balanceAfter) day.balance = item.balanceAfter;
		if (!item.cash && item.money.currency === currency)
			day.net = signed(toCents(day.net.amount) + item.cents, currency);
		const { cents: _, ...wire } = item;
		day.items.push(wire);
	}
	return days;
}

async function monthsWithData(
	userId: string,
	today: string,
): Promise<string[]> {
	const since = new Date(`${addDays(today, -PERIOD_BACK_DAYS)}T00:00:00Z`);
	const res = await db.execute<{ m: string }>(sql`
		select distinct to_char(occurred_at at time zone ${TIME_ZONE}, 'YYYY-MM') as m
		from (
			select occurred_at from transactions where user_id = ${userId} and occurred_at >= ${since}
			union all
			select occurred_at from money_in where user_id = ${userId} and occurred_at >= ${since}
		) x
		order by m desc`);
	const rows = (res as unknown as { rows?: { m: string }[] }).rows ?? res;
	return (rows as { m: string }[]).map((r) => r.m);
}

export async function feedMonth(
	userId: string,
	month: string,
	today: string,
	now = new Date(),
): Promise<FeedMonth> {
	const from = `${month}-01`;
	const to = monthEnd(month) < today ? monthEnd(month) : today;
	const [live, months] = await Promise.all([
		liveBalance(userId, now),
		monthsWithData(userId, today),
	]);
	const currency = live?.currency ?? "HUF";
	const items =
		from > today
			? []
			: (await itemsSince(userId, from, today, live)).filter(
					(i) => i.date >= from && i.date <= to,
				);
	let inC = 0;
	let outC = 0;
	for (const i of items) {
		const c = convert(
			i.cents,
			i.money.currency,
			currency,
			live?.rate ?? (() => null),
		);
		if (c === null) continue;
		if (c > 0) inC += c;
		else outC -= c;
	}
	return {
		month,
		days: toDays(items, currency),
		in: money(inC / 100, currency),
		out: money(outC / 100, currency),
		months: months.includes(month) ? months : [month, ...months],
	};
}

const matches = (item: Raw, q: string) => {
	const needle = fold(q);
	if (!needle) return true;
	const digits = q.replace(/[^\d]/g, "");
	if (digits.length >= 2 && item.money.amount.replace(".", "").includes(digits))
		return true;
	return fold(`${item.title} ${item.detail ?? ""}`).includes(needle);
};

function filtered(items: Raw[], filter: FeedFilter): Raw[] {
	switch (filter) {
		case "unplanned":
			return items.filter((i) => i.unplanned);
		case "in":
			return items.filter((i) => i.kind === "in");
		case "friends":
			return items.filter((i) => i.person);
		case "bills":
			return items.filter((i) => i.kind === "out" && i.fixed);
		case "biggest":
			return [...items]
				.filter((i) => i.kind === "out" && !i.fixed && !i.person)
				.sort((a, b) => a.cents - b.cents)
				.slice(0, BIGGEST)
				.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
	}
}

/** Search the last year, or filter one month. */
export async function feedSearch(
	userId: string,
	opts: {
		q?: string;
		filter?: FeedFilter;
		month?: string;
		category?: string;
		from?: string;
		to?: string;
	},
	today: string,
	now = new Date(),
): Promise<FeedSearch> {
	const live = await liveBalance(userId, now);
	const currency = live?.currency ?? "HUF";
	const from =
		opts.from ??
		(opts.month ? `${opts.month}-01` : addDays(today, -PERIOD_BACK_DAYS));
	const end =
		opts.to ??
		(opts.month && monthEnd(opts.month) < today ? monthEnd(opts.month) : today);
	const to = end < today ? end : today;
	let items = (await itemsSince(userId, from, today, live)).filter(
		(i) => i.date >= from && i.date <= to,
	);
	if (opts.category)
		items = items.filter(
			(i) => i.kind === "out" && i.category === opts.category,
		);
	if (opts.filter) items = filtered(items, opts.filter);
	if (opts.q) items = items.filter((i) => matches(i, opts.q as string));
	const count = items.length;
	const sum = items.reduce((s, i) => {
		const c = convert(
			i.cents,
			i.money.currency,
			currency,
			live?.rate ?? (() => null),
		);
		return s + Math.abs(c ?? 0);
	}, 0);
	return {
		days: toDays(items.slice(0, SEARCH_MAX), currency),
		count,
		total: count ? money(sum / 100, currency) : null,
	};
}

/** One item, the balance after it, and the day it was in. */
export async function feedDetail(
	userId: string,
	id: string,
	today: string,
	now = new Date(),
): Promise<FeedDetail | null> {
	const [tx, inc] = await Promise.all([
		db.query.transactions.findFirst({
			columns: { occurredAt: true, source: true },
			where: (t, { and, eq }) => and(eq(t.id, id), eq(t.userId, userId)),
		}),
		db.query.moneyIn.findFirst({
			columns: { occurredAt: true },
			where: (m, { and, eq }) => and(eq(m.id, id), eq(m.userId, userId)),
		}),
	]);
	const at = tx?.occurredAt ?? inc?.occurredAt;
	if (!at) return null;
	// The local day of the item, give or take a day either side of UTC midnight.
	const from = addDays(at.toISOString().slice(0, 10), -1);
	const live = await liveBalance(userId, now);
	const items = await itemsSince(userId, from, today, live);
	const item = items.find((i) => i.id === id);
	if (!item) return null;
	const [days, note] = await Promise.all([
		loadDays(userId, item.date, item.date),
		tx
			? db
					.select({ note: purchaseContext.note })
					.from(purchaseContext)
					.where(
						and(
							eq(purchaseContext.userId, userId),
							eq(purchaseContext.transactionId, id),
						),
					)
					.then((r) => r[0]?.note ?? null)
			: Promise.resolve(null),
	]);
	const strip = ({ cents: _, ...wire }: Raw): FeedItem => wire;
	return {
		item: strip(item),
		dayLine: days.get(item.date)?.line ?? null,
		sameDay: items
			.filter((i) => i.date === item.date && i.id !== id)
			.map(strip),
		note,
		canRecategorise: item.kind === "out" && tx?.source !== undefined,
	};
}

/**
 * The user sorts a purchase: just this one, or every purchase at that shop,
 * past and future (the same answer "Who's this?" stores, #199).
 */
export async function recategorise(
	userId: string,
	id: string,
	category: string,
	scope: "one" | "shop",
): Promise<boolean> {
	const row = await db.query.transactions.findFirst({
		where: (t, { and, eq }) => and(eq(t.id, id), eq(t.userId, userId)),
	});
	if (!row) return false;
	await db
		.update(transactions)
		.set({ category })
		.where(and(eq(transactions.id, id), eq(transactions.userId, userId)));
	if (scope === "shop") {
		const { keyOf } = await import("../categorise/names");
		const key = keyOf(row);
		// Keep what the user already said about the shop, and its goal.
		const known = (await labelsOf(userId)).get(`out|${key}`);
		await setLabel(userId, key, {
			direction: "out",
			category,
			note: known?.note ?? null,
			goalId: known?.goalId ?? null,
		});
		// Purchases from a card notification are not bank entries: sort those too.
		const same = await db.query.transactions.findMany({
			columns: { id: true, merchantRaw: true, merchantName: true },
			where: (t, { eq }) => eq(t.userId, userId),
		});
		const ids = same.filter((t) => keyOf(t) === key).map((t) => t.id);
		for (const tid of ids)
			await db
				.update(transactions)
				.set({ category })
				.where(eq(transactions.id, tid));
	}
	return true;
}
