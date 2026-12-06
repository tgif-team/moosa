import { type Goal, goalSubjectWords, sentenceCase } from "@moosa/shared";
import { formatMoney } from "../money";
import {
	CONSCIOUS_COST_FACTOR,
	LIMIT_HELD_OVER_PACE,
	LIMIT_HELD_UNDER_PACE,
	LIMIT_OVER_CAP_MAX,
	LIMIT_OVER_PACE_SLOPE,
	LIMIT_WITHIN_PACE_BONUS,
	NEUTRAL,
	PACE_GRACE_DAYS,
	SWAP_AVOID_VALUE,
	SWAP_PREFER_VALUE,
} from "./constants";
import { type DayData, dayOf, type Prepared, type Purchase } from "./days";
import { parseSituation } from "./match";
import type { ContributorResult } from "./types-internal";
import {
	addDays,
	clamp,
	daysBetween,
	daysInMonth,
	sum,
	weekdayIndex,
} from "./util";

type LimitGoal = Extract<Goal, { type: "limit" }>;
type SwapGoal = Extract<Goal, { type: "swap" }>;

export type Period = { start: string; end: string; days: number };

/** The day, Monday-to-Sunday week or calendar month containing `date`. */
export function periodOf(
	date: string,
	period: "day" | "week" | "month",
): Period {
	if (period === "day") return { start: date, end: date, days: 1 };
	if (period === "week") {
		const start = addDays(date, -weekdayIndex(date));
		return { start, end: addDays(start, 6), days: 7 };
	}
	const start = `${date.slice(0, 8)}01`;
	const days = daysInMonth(date);
	return { start, end: addDays(start, days - 1), days };
}

export const matching = (day: DayData, goalId: string, side: string) =>
	day.purchases.filter((x) => x.goals.get(goalId) === side);

/** Spend on a limit goal from the period start through `date`. */
export function limitSpentToDate(p: Prepared, g: LimitGoal, date: string) {
	const per = periodOf(date, g.period);
	let spent = 0;
	for (let d = per.start; d <= date; d = addDays(d, 1))
		spent += sum(matching(dayOf(p, d), g.id, "subject").map((x) => x.amount));
	return { per, spent, elapsed: daysBetween(per.start, date) + 1 };
}

/** Purchase made after a Pause with a written reason, or marked as planned. */
export const isConscious = (x: Purchase) =>
	x.planned ||
	(x.reflection?.decision === "continued" &&
		x.reflection.reason.trim().length > 0);

/** Halves the part below neutral by the share of the spend that was a conscious choice. */
function soften(value: number, purchases: Purchase[]): number {
	if (value >= NEUTRAL) return value;
	const total = sum(purchases.map((x) => x.amount));
	const conscious = sum(purchases.filter(isConscious).map((x) => x.amount));
	const share = total > 0 ? conscious / total : 0;
	return NEUTRAL - (NEUTRAL - value) * (1 - CONSCIOUS_COST_FACTOR * share);
}

type GoalPart = {
	value: number;
	reason: string;
	ids: string[];
	offGoal: string[];
};

function weekdayName(date: string): string {
	return new Intl.DateTimeFormat("en-US", {
		timeZone: "UTC",
		weekday: "long",
	}).format(new Date(`${date}T12:00:00Z`));
}

function limitPart(p: Prepared, day: DayData, g: LimitGoal): GoalPart | null {
	const today = matching(day, g.id, "subject");
	const { per, spent, elapsed } = limitSpentToDate(p, g, day.date);
	const cap = Number(g.cap.amount);
	const evenPace = (cap * elapsed) / per.days;
	const periodWord = {
		day: p.reviewIsToday ? "today's" : `${weekdayName(day.date)}'s`,
		week: "this week's",
		month: "this month's",
	}[g.period];
	const money = (n: number) => formatMoney(n, p.currency);
	// "fast_food" reads as "fast food"; a reason starts with a capital.
	const subject = goalSubjectWords(g.subject);
	const when = p.reviewIsToday ? "today" : `on ${weekdayName(day.date)}`;
	if (today.length === 0) {
		if (day.purchases.length === 0) return null;
		const under = spent <= evenPace;
		return {
			value: under ? LIMIT_HELD_UNDER_PACE : LIMIT_HELD_OVER_PACE,
			reason: under
				? `No ${subject}; ${periodWord} limit is on pace`
				: `No ${subject} ${when}, though ${periodWord} limit is still past pace`,
			ids: [],
			offGoal: [],
		};
	}
	const allowance = cap * Math.min(1, (elapsed + PACE_GRACE_DAYS) / per.days);
	const position = allowance > 0 ? spent / allowance : Number.POSITIVE_INFINITY;
	let value: number;
	if (position <= 1) value = NEUTRAL + LIMIT_WITHIN_PACE_BONUS * (1 - position);
	else value = NEUTRAL - LIMIT_OVER_PACE_SLOPE * Math.log(position);
	if (spent > cap) value = Math.min(value, LIMIT_OVER_CAP_MAX);
	value = soften(clamp(value, 0, 100), today);
	const ids = today.map((x) => x.t.id);
	const used = `${money(spent)} of ${money(cap)}`;
	let reason: string;
	if (spent > cap)
		reason = `${sentenceCase(subject)} went over ${periodWord} limit (${used})`;
	else if (position > 1)
		reason = `${sentenceCase(subject)} pushed ${periodWord} limit past pace (${used})`;
	else
		reason = `${sentenceCase(subject)} stayed within ${periodWord} pace (${used})`;
	return { value, reason, ids, offGoal: position > 1 ? ids : [] };
}

/** A swap goal's avoid and prefer purchases that day, inside the goal's situation. */
export function swapHits(day: DayData, g: SwapGoal) {
	const s = parseSituation(g.situation);
	const f = day.features;
	const weekday = weekdayIndex(day.date);
	const named = s.workout || s.longDay || s.deadline || s.night || s.weekend;
	const dayFits =
		!named ||
		(s.workout && !!f?.workout) ||
		(s.longDay && !!f?.longDay) ||
		(s.deadline && !!f?.deadline) ||
		(s.weekend && weekday >= 5);
	// Weekdays and times of day come without any of the features above.
	const timed = s.weekdays.length > 0 || s.bands.length > 0;
	const inTime = (x: Purchase) =>
		(!s.weekdays.length || s.weekdays.includes(weekday)) &&
		(!s.bands.length || s.bands.some((b) => b === x.context?.timeOfDay));
	const applies = (x: Purchase) =>
		timed ? inTime(x) : dayFits || (s.night && x.night);
	return {
		avoid: matching(day, g.id, "avoid").filter(applies),
		prefer: matching(day, g.id, "prefer").filter(applies),
	};
}

function swapPart(day: DayData, g: SwapGoal): GoalPart | null {
	const { avoid, prefer } = swapHits(day, g);
	if (avoid.length === 0 && prefer.length === 0) return null;
	const values: number[] = [];
	if (avoid.length) values.push(soften(SWAP_AVOID_VALUE, avoid));
	if (prefer.length) values.push(SWAP_PREFER_VALUE);
	const value = sum(values) / values.length;
	const reason =
		avoid.length && prefer.length
			? `Mixed: ${g.avoid} and ${g.prefer} (${g.situation})`
			: avoid.length
				? `Went for ${g.avoid} (${g.situation})`
				: `Chose ${g.prefer} over ${g.avoid} (${g.situation})`;
	return {
		value,
		reason,
		ids: [...avoid, ...prefer].map((x) => x.t.id),
		offGoal: avoid.map((x) => x.t.id),
	};
}

export type GoalsResult = ContributorResult & { offGoalIds: Set<string> };

/**
 * Goals (40%, the lead): the mean of each goal's part for the day.
 * Limit: the period-to-date position against an even pace (with one day of
 * grace); a day with spending that kept clear of the goal counts as held.
 * Swap: an "avoid" purchase in the goal's situation pulls down, a "prefer"
 * one lifts. Save-toward goals have no daily signal yet (no balance data).
 */
export function goalsContributor(p: Prepared, day: DayData): GoalsResult {
	const parts: GoalPart[] = [];
	for (const g of p.goals) {
		const part =
			g.type === "limit"
				? limitPart(p, day, g)
				: g.type === "swap"
					? swapPart(day, g)
					: null;
		if (part) parts.push(part);
	}
	if (parts.length === 0)
		return {
			key: "goals",
			value: null,
			reason: p.goals.length ? "Nothing touched your goals" : "No goals set",
			transactionIds: [],
			offGoalIds: new Set(),
		};
	const value = sum(parts.map((x) => x.value)) / parts.length;
	// The part that pulls the bar the way it went explains it: the lowest
	// goal when the bar is below neutral, the highest otherwise.
	const down = value < NEUTRAL;
	const lead = [...parts].sort((a, b) =>
		down ? a.value - b.value : b.value - a.value,
	)[0];
	return {
		key: "goals",
		value,
		reason: lead.reason.charAt(0).toUpperCase() + lead.reason.slice(1),
		transactionIds: [...new Set(parts.flatMap((x) => x.ids))],
		offGoalIds: new Set(parts.flatMap((x) => x.offGoal)),
	};
}
