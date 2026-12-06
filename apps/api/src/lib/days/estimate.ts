/**
 * What a planned item usually costs (#268), from the user's own history:
 * the past times something with a similar title happened and what was
 * spent around them. Also the rest of a usual day, outside any event. Pure,
 * rules and counts only; the model never decides a number here.
 */

import type { CostEstimate } from "@moosa/shared";
import { formatMoney } from "../money";
import { toTransaction } from "../patterns/rows";
import { localDay, localMinutes, shiftDay } from "../patterns/similar";
import { detectFixedCosts } from "../review/fixed-costs";
import type { RawTransaction } from "../review/load";
import { knownCategory } from "../score/match";
import { median, normalise, weekdayIndex } from "../score/util";
import { mainCurrency } from "./build";
import { FOOD_OUT } from "./compare";

/** Spending this long before an event's start counts toward it. */
export const BEFORE_MIN = 60;
/** And this long after its end. */
export const AFTER_MIN = 90;
/** At most this many past times are looked at, the most alike first. */
export const MAX_BASIS = 12;
/** Fewer past times than this is "no history yet". */
export const MIN_BASIS = 2;
/** The everyday rest is read from this many days back. */
export const REST_DAYS = 28;
/** A side purchase is named when it happens on 20–80% of the times, at least twice. */
const EXTRA_MIN = 0.2;
const EXTRA_MAX = 0.8;
const EXTRA_TIMES = 2;
const DAY_MIN = 1440;

export type EventLike = {
	id?: string;
	kind: "class" | "deadline" | "all_day";
	title: string;
	/** "you" for an event the user added in Moosa. */
	source?: string;
	startsAt: Date;
	endsAt: Date;
};

export type Spend = {
	row: RawTransaction;
	/** Local day. */
	date: string;
	/** Local minutes after midnight; null when only the date is real. */
	minutes: number | null;
	amount: number;
};

/** The user's spending and events, read once per request. */
export type History = {
	currency: string;
	/** Day → spending in the main currency, fixed costs left out. */
	byDate: Map<string, Spend[]>;
	/** Day → timed and all-day events starting that day. */
	eventsByDate: Map<string, EventLike[]>;
	events: EventLike[];
};

export function historyFrom(raw: {
	transactions: (RawTransaction & { dateOnly?: boolean })[];
	events: EventLike[];
}): History {
	const spending = raw.transactions.filter((t) => Number(t.amount) > 0);
	const currency = mainCurrency(spending);
	const fixed = new Set(detectFixedCosts(spending.map(toTransaction)));
	const byDate = new Map<string, Spend[]>();
	for (const row of spending) {
		if (row.currency !== currency || fixed.has(row.id)) continue;
		const date = localDay(row.occurredAt);
		const list = byDate.get(date) ?? [];
		list.push({
			row,
			date,
			minutes: row.dateOnly ? null : localMinutes(row.occurredAt),
			amount: Number(row.amount),
		});
		byDate.set(date, list);
	}
	const eventsByDate = new Map<string, EventLike[]>();
	for (const e of raw.events) {
		if (e.kind === "deadline") continue;
		const date = localDay(e.startsAt);
		const list = eventsByDate.get(date) ?? [];
		list.push(e);
		eventsByDate.set(date, list);
	}
	return { currency, byDate, eventsByDate, events: raw.events };
}

/** Rounded the way the app says "about": forints to 100. */
export function about(value: number, currency: string): number {
	return currency === "HUF"
		? Math.round(value / 100) * 100
		: Math.round(value * 100) / 100;
}

/** Linear-interpolated percentile of sorted numbers. */
export function percentile(sorted: number[], p: number): number {
	if (!sorted.length) return 0;
	const at = (sorted.length - 1) * p;
	const lo = Math.floor(at);
	const hi = Math.ceil(at);
	return (
		(sorted[lo] as number) +
		((sorted[hi] as number) - (sorted[lo] as number)) * (at - lo)
	);
}

const STOP = new Set(
	"a an the and or with at in on of to for my me i is az a es egy".split(" "),
);

/** A title's words: accents stripped, no small or number words. */
export function titleTokens(title: string): string[] {
	return [
		...new Set(
			normalise(title)
				.split(" ")
				.filter((w) => w.length >= 2 && !STOP.has(w) && !/\d/.test(w)),
		),
	];
}

/** How alike two titles are, 0–1: shared words over the longer title's. */
export function titleLikeness(a: string, b: string): number {
	const ta = titleTokens(a);
	const tb = titleTokens(b);
	if (!ta.length || !tb.length) {
		const na = normalise(a);
		return na && na === normalise(b) ? 1 : 0;
	}
	const shared = ta.filter((w) => tb.includes(w)).length;
	return shared / Math.max(ta.length, tb.length);
}

export const LIKE_ENOUGH = 0.5;

/** "morning", "afternoon" or "evening" for local minutes. */
export function band(min: number): "morning" | "afternoon" | "evening" {
	const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN;
	return m < 12 * 60 ? "morning" : m < 17 * 60 ? "afternoon" : "evening";
}

/** An event's local day and its spending window, in minutes of that day. */
export function windowOf(e: EventLike): {
	date: string;
	from: number;
	to: number;
} {
	const date = localDay(e.startsAt);
	if (e.kind === "all_day") return { date, from: 0, to: DAY_MIN };
	const start = localMinutes(e.startsAt);
	const length = Math.max(
		0,
		Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000),
	);
	return {
		date,
		from: start - BEFORE_MIN,
		to: start + length + AFTER_MIN,
	};
}

/** Timed spending on `date` inside [from, to]. */
export function spendIn(
	h: History,
	date: string,
	from: number,
	to: number,
): Spend[] {
	return (h.byDate.get(date) ?? []).filter(
		(s) => s.minutes !== null && s.minutes >= from && s.minutes <= to,
	);
}

/** Digits-words out: "SPAR 1234 BUDAPEST" → "SPAR BUDAPEST". */
export const withoutNumbers = (s: string) =>
	s
		.split(/\s+/)
		.filter((w) => w && !/\d/.test(w))
		.join(" ");

const merchantKey = (row: RawTransaction) =>
	normalise(withoutNumbers(row.merchantName ?? row.merchantRaw)) ||
	`category:${row.category ?? "other"}`;

/** What the user calls a merchant: its name, numbers out, or its category. */
export const merchantLabel = (row: RawTransaction) =>
	withoutNumbers(row.merchantName ?? row.merchantRaw) ||
	(row.category ?? "something").replace(/_/g, " ");

export type EstimateResult = {
	estimate: CostEstimate;
	/** Every purchase in the past windows, for goal links. */
	matched: Spend[];
	/** A purchase behind `extra`, for wording it without the user's details. */
	extraRow: RawTransaction | null;
};

/** Money as the app shows it. */
const fmt = (n: number, currency: string) => formatMoney(n, currency);

function range(low: number, high: number, currency: string): string {
	if (low === high) return fmt(low, currency);
	if (currency === "HUF")
		return `${fmt(low, currency).replace(/ Ft$/, "")}–${fmt(high, currency)}`;
	return `${fmt(low, currency)} to ${fmt(high, currency)}`;
}

/** The rule-written line, used whenever the model's words are missing. */
export function estimateLine(
	e: Omit<CostEstimate, "line">,
	currency: string,
): string {
	if (e.basis < MIN_BASIS || e.low === null || e.high === null)
		return "No history for this yet, so no guess.";
	const base = `Usually ${range(Number(e.low.amount), Number(e.high.amount), currency)}`;
	if (!e.extra) return `${base}.`;
	const pct = Math.round(e.extra.chance * 100);
	return `${base}, but ${pct}% of the time you buy at ${e.extra.label}, about ${fmt(Number(e.extra.amount.amount), e.extra.amount.currency)}.`;
}

const money = (n: number, currency: string) => ({
	amount: String(Math.max(0, n)),
	currency,
});

/**
 * Moosa's estimate for an item titled `title` on `date` (at `startMin`
 * when it has a time): past events before `date` alike enough, the most
 * alike first, then the same weekday and time of day, then the newest.
 */
export function estimateFor(
	h: History,
	item: { title: string; date: string; startMin: number | null },
): EstimateResult {
	const weekday = weekdayIndex(item.date);
	const ranked = h.events
		.filter((e) => e.kind !== "deadline" && localDay(e.startsAt) < item.date)
		.map((e) => ({ e, like: titleLikeness(item.title, e.title) }))
		.filter((x) => x.like >= LIKE_ENOUGH)
		.map((x) => {
			const date = localDay(x.e.startsAt);
			let tie = weekdayIndex(date) === weekday ? 1 : 0;
			if (
				item.startMin !== null &&
				x.e.kind !== "all_day" &&
				band(localMinutes(x.e.startsAt)) === band(item.startMin)
			)
				tie += 1;
			return { ...x, tie, at: x.e.startsAt.getTime() };
		})
		.sort((a, b) => b.like - a.like || b.tie - a.tie || b.at - a.at);
	// One time per day: a repeated all-day row or a split booking is one occurrence.
	const seen = new Set<string>();
	const picked = ranked
		.filter((x) => {
			const day = localDay(x.e.startsAt);
			if (seen.has(day)) return false;
			seen.add(day);
			return true;
		})
		.slice(0, MAX_BASIS);
	const times = picked.map((x) => {
		const w = windowOf(x.e);
		return spendIn(h, w.date, w.from, w.to);
	});
	const matched = times.flat();
	const currency = h.currency;
	const basis = times.length;
	if (basis < MIN_BASIS) {
		const e = {
			usual: null,
			low: null,
			high: null,
			basis,
			extra: null,
		};
		return {
			estimate: { ...e, line: estimateLine(e, currency) },
			matched,
			extraRow: null,
		};
	}
	const totals = times
		.map((spends) => spends.reduce((s, x) => s + x.amount, 0))
		.sort((a, b) => a - b);
	const usual = about(median(totals) ?? 0, currency);
	const low = about(percentile(totals, 0.25), currency);
	const high = about(percentile(totals, 0.75), currency);
	// Side purchases: a merchant bought at on some of the times, not most.
	const byKey = new Map<
		string,
		{ times: number; amounts: number[]; row: RawTransaction }
	>();
	for (const spends of times) {
		const perKey = new Map<string, { sum: number; row: RawTransaction }>();
		for (const s of spends) {
			const key = merchantKey(s.row);
			const was = perKey.get(key);
			perKey.set(key, { sum: (was?.sum ?? 0) + s.amount, row: s.row });
		}
		for (const [key, v] of perKey) {
			const was = byKey.get(key) ?? { times: 0, amounts: [], row: v.row };
			was.times += 1;
			was.amounts.push(v.sum);
			byKey.set(key, was);
		}
	}
	const extraPick = [...byKey.values()]
		.map((v) => ({ ...v, chance: v.times / basis }))
		.filter(
			(v) =>
				v.times >= EXTRA_TIMES &&
				v.chance >= EXTRA_MIN &&
				v.chance <= EXTRA_MAX,
		)
		.sort(
			(a, b) =>
				b.chance - a.chance ||
				(median(b.amounts) ?? 0) - (median(a.amounts) ?? 0),
		)[0];
	const extra = extraPick
		? {
				label: merchantLabel(extraPick.row),
				chance: Math.round(extraPick.chance * 100) / 100,
				amount: money(
					about(median(extraPick.amounts) ?? 0, currency),
					currency,
				),
			}
		: null;
	const e = {
		usual: money(usual, currency),
		low: money(low, currency),
		high: money(high, currency),
		basis,
		extra,
	};
	return {
		estimate: { ...e, line: estimateLine(e, currency) },
		matched,
		extraRow: extraPick?.row ?? null,
	};
}

/** An estimate with no history: a spend the user names with their own figure. */
export function noHistory(): CostEstimate {
	const e = { usual: null, low: null, high: null, basis: 0, extra: null };
	return { ...e, line: estimateLine(e, "HUF") };
}

/** Timed spending windows of a day's events (all-day events have none). */
function eventWindows(h: History, date: string) {
	return (h.eventsByDate.get(date) ?? [])
		.filter((e) => e.kind === "class")
		.map(windowOf);
}

/**
 * The everyday rest: on the last REST_DAYS days before `date` that had
 * any spending, what was spent outside every timed event's window; the
 * median, rounded.
 */
export function restOfDay(h: History, date: string): number {
	const outside: number[] = [];
	for (let back = 1; back <= REST_DAYS; back++) {
		const d = shiftDay(date, -back);
		const spends = h.byDate.get(d);
		if (!spends?.length) continue;
		const windows = eventWindows(h, d);
		outside.push(
			spends
				.filter(
					(s) =>
						s.minutes === null ||
						!windows.some(
							(w) =>
								s.minutes !== null && s.minutes >= w.from && s.minutes <= w.to,
						),
				)
				.reduce((sum, s) => sum + s.amount, 0),
		);
	}
	return about(median(outside) ?? 0, h.currency);
}

/** A usual day's whole spending: the median of the last REST_DAYS days with any. */
export function usualDay(h: History, date: string): number | null {
	const totals: number[] = [];
	for (let back = 1; back <= REST_DAYS; back++) {
		const spends = h.byDate.get(shiftDay(date, -back));
		if (spends?.length) totals.push(spends.reduce((s, x) => s + x.amount, 0));
	}
	const m = median(totals);
	return m === null ? null : about(m, h.currency);
}

/** What `date` spent (fixed costs out); null with nothing. */
export const spentOn = (h: History, date: string) =>
	(h.byDate.get(date) ?? []).reduce((s, x) => s + x.amount, 0);

/** Lunch out, usually: eating out or delivery 11:00–15:00, on days with any (last REST_DAYS days). */
export function usualLunch(h: History, date: string): number | null {
	const totals: number[] = [];
	for (let back = 1; back <= REST_DAYS; back++) {
		const lunch = (h.byDate.get(shiftDay(date, -back)) ?? []).filter(
			(s) =>
				s.minutes !== null &&
				s.minutes >= 11 * 60 &&
				s.minutes <= 15 * 60 &&
				FOOD_OUT.has(knownCategory(toTransaction(s.row)) ?? ""),
		);
		if (lunch.length) totals.push(lunch.reduce((s, x) => s + x.amount, 0));
	}
	const m = median(totals);
	return m === null ? null : about(m, h.currency);
}
