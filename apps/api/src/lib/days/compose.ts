/**
 * One day's plan put together (#268): the stored plan (if any) and the
 * day's events, each item with its estimate, goal links and, on a past
 * day, what was really spent around it. Pure; no model words here.
 */

import type {
	CostEstimate,
	DayPlan,
	Goal,
	Money,
	PlanItem,
	PlanSuggestion,
} from "@moosa/shared";
import { localDay, localMinutes } from "../patterns/similar";
import type { RawTransaction } from "../review/load";
import { goalPhrases } from "../score/match";
import { normalise } from "../score/util";
import {
	AFTER_MIN,
	BEFORE_MIN,
	type EventLike,
	estimateFor,
	type History,
	restOfDay,
	type Spend,
	spendIn,
	spentOn,
	usualLunch,
} from "./estimate";
import {
	goalLinks,
	pickSuggestion,
	planGoals,
	type SuggestionCore,
	titleGoalLinks,
} from "./plan-rules";

/** What `day_plans.suggestion` keeps: the answer, and what was answered. */
export type StoredSuggestion = {
	id: string;
	answer: "accepted" | "skipped";
	core?: SuggestionCore;
	text?: string;
};

export type StoredItem = {
	id: string;
	eventId: string | null;
	title: string;
	startMin: number | null;
	endMin: number | null;
	estimate: CostEstimate;
	/** Whole units as text; null means Moosa's usual counts. */
	expected: string | null;
	active: boolean;
};

export type StoredPlan = {
	id: string;
	suggestion: StoredSuggestion | null;
	intentions: string[];
	rest: string | null;
	currency: string;
	items: StoredItem[];
};

/** An event the user added in Moosa and the same one synced back from the phone: shown once. */
export function dedupeYours<T extends EventLike>(events: T[]): T[] {
	const key = (e: EventLike) => `${normalise(e.title)}|${e.startsAt.getTime()}`;
	const yours = new Set(
		events.filter((e) => e.source === "you").map((e) => key(e)),
	);
	return events.filter((e) => e.source === "you" || !yours.has(key(e)));
}

/** The day's events a plan holds: booked time and all-day items, not bare deadlines. */
export function planEventsOn(events: EventLike[], date: string): EventLike[] {
	return events.filter((e) => {
		if (!e.id) return false;
		if (e.kind === "all_day")
			return localDay(e.startsAt) <= date && date < localDay(e.endsAt);
		return e.kind === "class" && localDay(e.startsAt) === date;
	});
}

/** Local start and end minutes of an event on its day; null for all-day. */
export function timesOf(e: EventLike): {
	startMin: number | null;
	endMin: number | null;
} {
	if (e.kind === "all_day") return { startMin: null, endMin: null };
	const startMin = localMinutes(e.startsAt);
	const length = Math.max(
		1,
		Math.round((e.endsAt.getTime() - e.startsAt.getTime()) / 60_000),
	);
	return { startMin, endMin: startMin + length };
}

export type Composed = {
	plan: Omit<DayPlan, "room" | "conclusion" | "told">;
	/** The suggestion before it was answered; null when none or answered. */
	open: SuggestionCore | null;
	/** Item id → the purchases behind its estimate and its side purchase. */
	matched: Map<string, Spend[]>;
	extraRows: Map<string, RawTransaction | null>;
	bookedHours: number;
	currency: string;
};

const money = (n: number, currency: string): Money => ({
	amount: String(Math.max(0, Math.round(n * 100) / 100)),
	currency,
});

export function compose(input: {
	date: string;
	today: string;
	h: History;
	/** All loaded events, deduped, with `source`. */
	events: EventLike[];
	plan: StoredPlan | null;
	goals: Goal[];
}): Composed {
	const { date, today, h, plan, goals } = input;
	const currency = plan?.currency ?? h.currency;
	const phrases = goalPhrases(goals);
	const dayEvents = planEventsOn(input.events, date);
	const byId = new Map(input.events.map((e) => [e.id, e]));
	const past = date < today;
	const matched = new Map<string, Spend[]>();
	const extraRows = new Map<string, RawTransaction | null>();

	const actualOf = (startMin: number | null, endMin: number | null) =>
		past && startMin !== null && endMin !== null
			? money(
					spendIn(h, date, startMin - BEFORE_MIN, endMin + AFTER_MIN).reduce(
						(s, x) => s + x.amount,
						0,
					),
					currency,
				)
			: null;

	const items: PlanItem[] = [];
	const live = (e: EventLike): PlanItem => {
		const { startMin, endMin } = timesOf(e);
		const id = `event:${e.id}`;
		const est = estimateFor(h, { title: e.title, date, startMin });
		matched.set(id, est.matched);
		extraRows.set(id, est.extraRow);
		return {
			id,
			eventId: e.id ?? null,
			title: e.title,
			startMin,
			endMin,
			source: e.source === "you" ? "you" : "calendar",
			estimate: est.estimate,
			expected: est.estimate.usual ?? money(0, currency),
			yours: false,
			goalIds: goalLinks(est.matched, goals, phrases),
			actual: actualOf(startMin, endMin),
		};
	};

	const held = new Set(plan?.items.map((i) => i.eventId) ?? []);
	for (const s of plan?.items ?? []) {
		if (!s.active) continue;
		const event = s.eventId ? byId.get(s.eventId) : undefined;
		const est = estimateFor(h, { title: s.title, date, startMin: s.startMin });
		matched.set(s.id, est.matched);
		extraRows.set(s.id, est.extraRow);
		const goalIds =
			s.eventId === null && s.startMin === null
				? titleGoalLinks(s.title, goals, phrases)
				: goalLinks(est.matched, goals, phrases);
		items.push({
			id: s.id,
			eventId: s.eventId,
			title: s.title,
			startMin: s.startMin,
			endMin: s.endMin,
			source: event && event.source !== "you" ? "calendar" : "you",
			estimate: s.estimate,
			expected:
				s.expected !== null
					? money(Number(s.expected), currency)
					: (s.estimate.usual ?? money(0, currency)),
			yours: s.expected !== null,
			goalIds,
			actual: s.eventId ? actualOf(s.startMin, s.endMin) : null,
		});
	}
	for (const e of dayEvents) if (!held.has(e.id ?? "")) items.push(live(e));

	// Each purchase counts for one item only: the one it happened during,
	// else the nearest whose window holds it. Overlapping windows (a lunch
	// between two classes) would otherwise count it twice.
	if (past)
		assignActuals(items, spendIn(h, date, -BEFORE_MIN, 2 * DAY_MIN), currency);

	// All-day first, then by time, spends with no time last.
	const rank = (i: PlanItem) =>
		i.startMin !== null ? 1 : i.eventId !== null ? 0 : 2;
	items.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(a.startMin ?? 0) - (b.startMin ?? 0) ||
			a.title.localeCompare(b.title),
	);

	const rest =
		plan?.rest !== null && plan?.rest !== undefined
			? Number(plan.rest)
			: restOfDay(h, date);
	const expected =
		items.reduce((s, i) => s + Number(i.expected.amount), 0) + rest;
	const bookedHours = dayEvents
		.filter((e) => e.kind === "class")
		.reduce(
			(s, e) => s + (e.endsAt.getTime() - e.startsAt.getTime()) / 3_600_000,
			0,
		);

	let open: SuggestionCore | null = null;
	let suggestion: PlanSuggestion | null = null;
	const kept = plan?.suggestion ?? null;
	if (kept?.answer === "accepted" && kept.core)
		suggestion = {
			...kept.core,
			text: kept.text ?? "",
			answer: "accepted",
		};
	else if (!kept && !past) {
		open = pickSuggestion({
			items,
			goals,
			bookedHours,
			lunch: usualLunch(h, date),
			currency,
		});
	}
	if (suggestion && !suggestion.text) suggestion = null;

	return {
		plan: {
			date,
			when: past ? "past" : date === today ? "today" : "ahead",
			set: !!plan,
			items,
			rest: money(rest, currency),
			expected: money(expected, currency),
			goals: planGoals(items, goals, h, date),
			// The open suggestion's words are added by the caller.
			suggestion,
			intentions: plan?.intentions ?? [],
			spent: date <= today ? money(spentOn(h, date), currency) : null,
		},
		open,
		matched,
		extraRows,
		bookedHours: Math.round(bookedHours * 10) / 10,
		currency,
	};
}

/** The plan in short, for the day list. */
export function summaryOf(c: Composed) {
	return {
		set: c.plan.set,
		items: c.plan.items.length,
		expected: c.plan.expected,
	};
}

const DAY_MIN = 1440;

/** How far a minute is from an item's own time; 0 inside it. */
const distance = (min: number, start: number, end: number) =>
	min < start ? start - min : min > end ? min - end : 0;

/**
 * Sets each timed item's `actual` from `spends`, giving every purchase to
 * exactly one item: the nearest one whose window (BEFORE_MIN before to
 * AFTER_MIN after) holds it, the earlier item on a tie.
 */
export function assignActuals(
	items: PlanItem[],
	spends: Spend[],
	currency: string,
): void {
	const timed = items.filter(
		(i) => i.actual !== null && i.startMin !== null && i.endMin !== null,
	);
	const sums = new Map<PlanItem, number>(timed.map((i) => [i, 0]));
	for (const sp of spends) {
		if (sp.minutes === null) continue;
		const m = sp.minutes;
		let best: PlanItem | null = null;
		let bestD = Number.POSITIVE_INFINITY;
		for (const i of timed) {
			const start = i.startMin as number;
			const end = i.endMin as number;
			if (m < start - BEFORE_MIN || m > end + AFTER_MIN) continue;
			const d = distance(m, start, end);
			if (d < bestD) {
				best = i;
				bestD = d;
			}
		}
		if (best) sums.set(best, (sums.get(best) ?? 0) + sp.amount);
	}
	for (const [i, sum] of sums) i.actual = money(sum, currency);
}
