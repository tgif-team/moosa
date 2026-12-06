import { localDate } from "@moosa/db";
import type {
	CreateGoal,
	Goal,
	GoalMover,
	GoalProgress,
	GoalState,
} from "@moosa/shared";
import { daysUntil, toCents } from "./balance/math";
import { initialsOf, logoOf } from "./period/logos";
import { loadStoredWindow, scoreInputFor } from "./review/load";
import { nextDue } from "./score/checkin";
import { dayOf, type Prepared, type Purchase, prepare } from "./score/days";
import { matching, periodOf, swapHits } from "./score/goals";
import { addDays, daysBetween, toMoney } from "./score/util";

// #240: where each goal stands this period, for the Goals tab, with the same
// purchase matching the score uses (rules plus the AI's stored decisions).

type LimitGoal = Extract<Goal, { type: "limit" }>;
type SwapGoal = Extract<Goal, { type: "swap" }>;
type SaveGoal = Extract<Goal, { type: "save_toward" }>;

/** Full periods looked back on for the trend and what is usual. */
export const TREND_PERIODS = 4;
/** Days of any data before Moosa says what is usual (#249, MVP decision 8). */
export const LEARNING_DAYS = 14;

const datesOf = (start: string, end: string) => {
	const out: string[] = [];
	for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
	return out;
};

function subjectIn(p: Prepared, goalId: string, start: string, end: string) {
	return datesOf(start, end).flatMap((d) =>
		matching(dayOf(p, d), goalId, "subject"),
	);
}

const total = (xs: Purchase[]) => xs.reduce((a, x) => a + x.amount, 0);

const moverOf = (x: Purchase, side?: "avoid" | "prefer"): GoalMover => {
	const name = x.t.merchantName ?? x.t.merchantRaw;
	return {
		id: x.t.id,
		name,
		logo: logoOf(name),
		initials: initialsOf(name),
		category: x.t.category ?? null,
		money: x.t.money,
		at: x.t.occurredAt,
		...(side ? { side } : {}),
	};
};

const biggest = (xs: Purchase[]) =>
	[...xs].sort(
		(a, b) =>
			b.amount - a.amount || b.t.occurredAt.localeCompare(a.t.occurredAt),
	);

/** The full periods before the one holding `today`, oldest first. */
export function previousPeriods(
	today: string,
	period: LimitGoal["period"],
	n = TREND_PERIODS,
) {
	const out: { start: string; end: string }[] = [];
	let start = periodOf(today, period).start;
	for (let i = 0; i < n; i++) {
		const prev = periodOf(addDays(start, -1), period);
		out.unshift({ start: prev.start, end: prev.end });
		start = prev.start;
	}
	return out;
}

/**
 * What is usual per period for a limit goal: the average of the last four
 * full periods that all lie inside the user's data. Null while Moosa is still
 * learning (less than two weeks of data, or not one full period yet).
 */
export function usualOf(
	p: Prepared,
	goal: Pick<LimitGoal, "id" | "period">,
	today: string,
): number | null {
	const first = p.firstDataDate;
	if (!first || daysBetween(first, today) < LEARNING_DAYS) return null;
	const full = previousPeriods(today, goal.period).filter(
		(x) => x.start >= first,
	);
	if (full.length === 0) return null;
	return (
		full.reduce((a, x) => a + total(subjectIn(p, goal.id, x.start, x.end)), 0) /
		full.length
	);
}

function limitState(spent: number, cap: number, elapsed: number, days: number) {
	if (spent > cap) return "over";
	return spent > (cap * elapsed) / days ? "close" : "on_track";
}

export function limitProgress(
	p: Prepared,
	g: LimitGoal,
	today: string,
): GoalProgress {
	const per = periodOf(today, g.period);
	const now = subjectIn(p, g.id, per.start, today);
	const spent = total(now);
	const cap = Number(g.cap.amount);
	const elapsed = daysBetween(per.start, today) + 1;
	const cur = g.cap.currency;
	return {
		type: "limit",
		id: g.id,
		state: limitState(spent, cap, elapsed, per.days),
		period: { start: per.start, end: per.end, spent: toMoney(spent, cur) },
		todayIndex: elapsed - 1,
		days: per.days,
		cap: g.cap,
		usual: ((u) => (u === null ? null : toMoney(u, cur)))(usualOf(p, g, today)),
		movers: biggest(now)
			.slice(0, 3)
			.map((x) => moverOf(x)),
		trend: previousPeriods(today, g.period).map((x) => ({
			...x,
			spent: toMoney(total(subjectIn(p, g.id, x.start, x.end)), cur),
		})),
	};
}

export function swapProgress(
	p: Prepared,
	g: SwapGoal,
	today: string,
): GoalProgress {
	const per = periodOf(today, "week");
	const avoid: Purchase[] = [];
	const prefer: Purchase[] = [];
	for (const d of datesOf(per.start, today)) {
		const hits = swapHits(dayOf(p, d), g);
		avoid.push(...hits.avoid);
		prefer.push(...hits.prefer);
	}
	const state: GoalState =
		avoid.length === 0
			? "on_track"
			: prefer.length >= avoid.length
				? "close"
				: "over";
	const movers = [
		...biggest(avoid).map((x) => moverOf(x, "avoid")),
		...biggest(prefer).map((x) => moverOf(x, "prefer")),
	]
		.sort((a, b) => b.at.localeCompare(a.at))
		.slice(0, 3);
	return {
		type: "swap",
		id: g.id,
		state,
		period: {
			start: per.start,
			end: per.end,
			spent: toMoney(total(avoid), p.currency),
		},
		todayIndex: daysBetween(per.start, today),
		days: per.days,
		avoided: avoid.length,
		preferred: prefer.length,
		movers,
	};
}

/**
 * A saving goal against a straight line from when its saving started to its
 * date, the same test as the score's check-in (`goalCheckIns`), so Today and
 * Goals never disagree. A recurring goal is measured to its next due date.
 */
export function saveProgress(
	p: Prepared,
	g: SaveGoal,
	today: string,
): GoalProgress {
	const cur = g.target.currency;
	const target = Number(g.target.amount);
	const by = nextDue(g.by, g.every, today, g.until);
	const days = Math.max(1, daysUntil(today, by));
	// The same spread as safe to spend (#270): the target over the days left.
	const perDay = by > today ? toCents(g.target.amount) / days / 100 : 0;
	const seen = p.saving?.[g.id];
	const tracked = seen !== undefined && seen.from <= today;
	const saved = tracked ? Math.max(0, Number(seen.saved)) : null;
	const left = Math.max(0, target - (saved ?? 0));
	const perWeek = by > today ? (left * 7) / days : left;
	let state: GoalState = "learning";
	if (tracked && saved !== null) {
		const span = daysBetween(seen.from, by) + 1;
		const share =
			span > 0
				? Math.min(1, Math.max(0, (daysBetween(seen.from, today) + 1) / span))
				: 1;
		state = saved >= target * share ? "on_track" : "behind";
	}
	return {
		type: "save_toward",
		id: g.id,
		state,
		saved: saved === null ? null : toMoney(saved, cur),
		target: g.target,
		by,
		perWeek: toMoney(Math.round(perWeek / 100) * 100, cur),
		perDay: toMoney(Math.round(perDay / 10) * 10, cur),
	};
}

export function progressOf(
	p: Prepared,
	goals: Goal[],
	today: string,
): GoalProgress[] {
	return goals.map((g) =>
		g.type === "limit"
			? limitProgress(p, g, today)
			: g.type === "swap"
				? swapProgress(p, g, today)
				: saveProgress(p, g, today),
	);
}

/** Purchases, matching and savings as the score sees them through today. */
export async function preparedFor(
	userId: string,
	now = new Date(),
	extra: Goal[] = [],
): Promise<{ p: Prepared; today: string; goals: Goal[] }> {
	const today = localDate(now);
	const w = await loadStoredWindow(userId, today, today);
	const goals = [...w.goals, ...extra];
	const p = prepare(scoreInputFor({ ...w, goals }, today));
	return { p, today, goals: w.goals };
}

export async function goalProgress(
	userId: string,
	now = new Date(),
): Promise<GoalProgress[]> {
	const { p, today, goals } = await preparedFor(userId, now);
	return progressOf(p, goals, today);
}

/** A goal that is not saved yet, with an id only for matching. */
export const DRAFT_ID = "00000000-0000-4000-8000-000000000240";

export async function usualFor(
	userId: string,
	draft: Extract<CreateGoal, { type: "limit" }>,
	now = new Date(),
): Promise<number | null> {
	const goal: LimitGoal = { ...draft, id: DRAFT_ID };
	const { p, today } = await preparedFor(userId, now, [goal]);
	return usualOf(p, goal, today);
}
