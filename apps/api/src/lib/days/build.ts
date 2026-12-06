/**
 * One day as "Your days" shows it (#239): calendar events, workouts and
 * purchases on one local timeline, with the day's load. Pure.
 */

import type { Day, DayEvent, DayPurchase, DayWorkout } from "@moosa/shared";
import { toTransaction } from "../patterns/rows";
import { localDay, localMinutes, shiftDay } from "../patterns/similar";
import type { RawTransaction } from "../review/load";
import { dayLoad } from "../score/day-load";
import { toMoney } from "../score/util";

const DAY_MIN = 1440;

export type DaysInput = {
	events: {
		id?: string;
		kind: "class" | "deadline" | "all_day";
		title: string;
		/** "you" for an event the user added in Moosa (#268). */
		source?: string;
		startsAt: Date;
		endsAt: Date;
	}[];
	workouts: { startedAt: Date; endedAt?: Date | null }[];
	transactions: (RawTransaction & { dateOnly?: boolean })[];
	/** Pattern id → its evidence days. */
	patternDays: Map<string, string[]>;
	/** Comparison id → the days it counted. */
	comparisonDays: Map<string, string[]>;
};

/** Minutes after `date`'s local midnight, past 1440 on later days. */
function minutesOn(date: string, at: Date): number {
	const day = localDay(at);
	if (day === date) return localMinutes(at);
	let offset = 0;
	let d = date;
	// Events end at most a day or two later; stop early either way.
	while (d < day && offset < 3 * DAY_MIN) {
		d = shiftDay(d, 1);
		offset += DAY_MIN;
	}
	return offset + localMinutes(at);
}

const clock = (min: number) => {
	const m = ((min % DAY_MIN) + DAY_MIN) % DAY_MIN;
	return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** The day's events, an exam sitting once (its deadline row folded in). */
function eventsOn(date: string, input: DaysInput): DayEvent[] {
	const mine = input.events.filter((e) => {
		if (e.kind === "all_day")
			return localDay(e.startsAt) <= date && date < localDay(e.endsAt);
		return localDay(e.startsAt) === date;
	});
	const classes = mine.filter((e) => e.kind === "class");
	const out: DayEvent[] = [];
	for (const e of mine) {
		const startMin = e.kind === "all_day" ? 0 : minutesOn(date, e.startsAt);
		const endMin = e.kind === "all_day" ? DAY_MIN : minutesOn(date, e.endsAt);
		if (e.kind === "deadline") {
			const sitting = classes.find(
				(c) =>
					c.title === e.title && c.startsAt.getTime() === e.startsAt.getTime(),
			);
			if (sitting) continue;
		}
		const due =
			e.kind === "deadline" ||
			(e.kind === "class" &&
				mine.some(
					(d) =>
						d.kind === "deadline" &&
						d.title === e.title &&
						d.startsAt.getTime() === e.startsAt.getTime(),
				));
		const id = e.id ?? `${e.kind}:${e.startsAt.toISOString()}`;
		out.push({
			id,
			title: e.title,
			kind: e.kind,
			due,
			startMin,
			endMin,
			yours: e.source === "you",
		});
	}
	return out.sort(
		(a, b) =>
			Number(b.kind === "all_day") - Number(a.kind === "all_day") ||
			a.startMin - b.startMin ||
			a.title.localeCompare(b.title),
	);
}

function workoutsOn(date: string, input: DaysInput): DayWorkout[] {
	return input.workouts
		.filter((w) => localDay(w.startedAt) === date)
		.map((w) => {
			const timed = !!w.endedAt && w.endedAt.getTime() > w.startedAt.getTime();
			return timed
				? {
						startMin: minutesOn(date, w.startedAt),
						endMin: minutesOn(date, w.endedAt as Date),
					}
				: { startMin: null, endMin: null };
		})
		.sort((a, b) => (a.startMin ?? DAY_MIN) - (b.startMin ?? DAY_MIN));
}

/** The main currency of the user's spending: the one used most. */
export function mainCurrency(rows: { currency: string }[]): string {
	const used = new Map<string, number>();
	for (const r of rows) used.set(r.currency, (used.get(r.currency) ?? 0) + 1);
	return (
		[...used].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ??
		"HUF"
	);
}

export function buildDay(
	date: string,
	input: DaysInput,
	currency: string,
): Day {
	const purchases: DayPurchase[] = input.transactions
		.filter((t) => Number(t.amount) > 0 && localDay(t.occurredAt) === date)
		.map((t) => ({
			transaction: toTransaction(t),
			minutes: t.dateOnly ? null : localMinutes(t.occurredAt),
		}))
		.sort(
			(a, b) =>
				(a.minutes ?? DAY_MIN + 1) - (b.minutes ?? DAY_MIN + 1) ||
				a.transaction.occurredAt.localeCompare(b.transaction.occurredAt),
		);
	const spent = purchases
		.filter((p) => p.transaction.money.currency === currency)
		.reduce((sum, p) => sum + Number(p.transaction.money.amount), 0);
	const load = dayLoad({
		date,
		events: input.events,
		workouts: input.workouts,
	});
	const lastEndMin = load?.day.lastEndMin ?? null;
	const has = (m: Map<string, string[]>) =>
		[...m].filter(([, days]) => days.includes(date)).map(([id]) => id);
	return {
		date,
		events: eventsOn(date, input),
		workouts: workoutsOn(date, input),
		purchases,
		spent: toMoney(spent, currency),
		bookedHours: Math.round((load?.day.bookedHours ?? 0) * 10) / 10,
		lastEnd: lastEndMin === null ? null : clock(lastEndMin),
		heaviness: load?.heaviness ?? null,
		patternIds: has(input.patternDays),
		comparisonIds: has(input.comparisonDays),
		plan: null,
	};
}
