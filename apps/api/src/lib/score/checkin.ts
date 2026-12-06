import {
	categoryWords,
	type Goal,
	type GoalCheckIn,
	type TodaysRoom,
} from "@moosa/shared";
import { ON_PACE_BAND } from "./constants";
import { dayOf, type Prepared } from "./days";
import { limitSpentToDate, matching, periodOf, swapHits } from "./goals";
import { addDays, daysBetween, sum, toMoney } from "./util";

type LimitGoal = Extract<Goal, { type: "limit" }>;
type SwapGoal = Extract<Goal, { type: "swap" }>;
type LimitCheckIn = Extract<GoalCheckIn, { type: "limit" }>;

function limitCheckIn(p: Prepared, g: LimitGoal): LimitCheckIn {
	const date = p.date;
	const money = (n: number) => toMoney(n, p.currency);
	const cap = Number(g.cap.amount);
	const { per, spent, elapsed } = limitSpentToDate(p, g, date);
	const evenPace = (cap * elapsed) / per.days;
	const yesterday = sum(
		matching(dayOf(p, date), g.id, "subject").map((x) => x.amount),
	);
	const status: LimitCheckIn["status"] =
		spent > cap
			? "over_cap"
			: spent > evenPace * (1 + ON_PACE_BAND)
				? "over_pace"
				: spent < evenPace * (1 - ON_PACE_BAND)
					? "under_pace"
					: "on_pace";

	// Today's room: the period that contains today (a new one if yesterday closed a period).
	const today = addDays(date, 1);
	const samePeriod = periodOf(today, g.period).start === per.start;
	const remaining = samePeriod ? cap - spent : cap;
	const daysLeft = samePeriod
		? daysBetween(today, per.end) + 1
		: periodOf(today, g.period).days;

	const ids: string[] = [];
	for (let d = per.start; d <= date; d = addDays(d, 1))
		ids.push(...matching(dayOf(p, d), g.id, "subject").map((x) => x.t.id));

	return {
		type: "limit",
		goalId: g.id,
		label: g.originalWords,
		subject: g.subject,
		period: g.period,
		periodStart: per.start,
		periodEnd: per.end,
		cap: money(cap),
		spentSoFar: money(spent),
		evenPaceToDate: money(evenPace),
		yesterday: money(yesterday),
		yesterdayShareOfCap:
			cap > 0 ? Math.round((yesterday / cap) * 1000) / 1000 : 0,
		status,
		todayRoom: money(Math.max(0, remaining) / daysLeft),
		daysLeft,
		transactionIds: ids,
	};
}

function swapCheckIn(p: Prepared, g: SwapGoal): GoalCheckIn {
	const per = periodOf(p.date, "week");
	let avoidCount = 0;
	let preferCount = 0;
	let yesterdayAvoid = 0;
	let yesterdayPrefer = 0;
	const ids: string[] = [];
	for (let d = per.start; d <= p.date; d = addDays(d, 1)) {
		const { avoid, prefer } = swapHits(dayOf(p, d), g);
		avoidCount += avoid.length;
		preferCount += prefer.length;
		if (d === p.date) {
			yesterdayAvoid = avoid.length;
			yesterdayPrefer = prefer.length;
		}
		ids.push(...[...avoid, ...prefer].map((x) => x.t.id));
	}
	return {
		type: "swap",
		goalId: g.id,
		label: g.originalWords,
		avoid: g.avoid,
		prefer: g.prefer,
		periodStart: per.start,
		periodEnd: per.end,
		avoidCount,
		preferCount,
		yesterdayAvoid,
		yesterdayPrefer,
		status:
			avoidCount + preferCount === 0
				? "no_data"
				: avoidCount > preferCount
					? "slipping"
					: "on_track",
		transactionIds: ids,
	};
}

export const monthsLater = (date: string, n: number) => {
	const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
	const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
	return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last)))
		.toISOString()
		.slice(0, 10);
};

/** A repeating saving goal's current due date: its first one, moved on by whole periods. */
export function nextDue(
	by: string,
	every: "week" | "month" | undefined,
	today: string,
): string {
	if (!every) return by;
	let due = by;
	for (let n = 1; due < today; n++)
		due = every === "week" ? addDays(by, 7 * n) : monthsLater(by, n);
	return due;
}

/**
 * Goal check-ins for the reviewed day: limit goals against an even pace
 * (week = Monday to Sunday), swaps counted for the week so far, save-toward
 * goals spread over the days left (progress is not tracked yet).
 */
export function goalCheckIns(p: Prepared): GoalCheckIn[] {
	const today = addDays(p.date, 1);
	return p.goals.map((g): GoalCheckIn => {
		if (g.type === "limit") return limitCheckIn(p, g);
		if (g.type === "swap") return swapCheckIn(p, g);
		const target = Number(g.target.amount);
		const by = nextDue(g.by, g.every, today);
		const daysLeft = Math.max(0, daysBetween(today, by) + 1);
		const progress = p.saving?.[g.id];
		let tracked: Pick<
			Extract<GoalCheckIn, { type: "save_toward" }>,
			"saved" | "status"
		> = { status: "untracked" };
		if (progress && progress.from <= today) {
			const saved = Math.max(0, Number(progress.saved));
			const span = daysBetween(progress.from, by) + 1;
			const share =
				span > 0
					? Math.min(
							1,
							Math.max(0, (daysBetween(progress.from, today) + 1) / span),
						)
					: 1;
			tracked = {
				saved: { amount: saved.toFixed(2), currency: g.target.currency },
				status: saved >= target * share ? "on_track" : "behind",
			};
		}
		return {
			type: "save_toward",
			goalId: g.id,
			label: g.originalWords,
			target: toMoney(target, g.target.currency),
			by,
			...(g.every ? { every: g.every } : {}),
			daysLeft,
			perDayNeeded: toMoney(target / Math.max(1, daysLeft), g.target.currency),
			...tracked,
		};
	});
}

/** The tightest limit goal's room for today, relative to its even daily allowance. */
export function todaysRoom(checkIns: GoalCheckIn[]): TodaysRoom | null {
	let best: { room: TodaysRoom; tightness: number } | null = null;
	for (const c of checkIns) {
		if (c.type !== "limit") continue;
		const per = periodOf(c.periodStart, c.period).days;
		const daily = Number(c.cap.amount) / per;
		const tightness = daily > 0 ? Number(c.todayRoom.amount) / daily : 0;
		if (!best || tightness < best.tightness)
			best = {
				tightness,
				room: {
					goalId: c.goalId,
					label: categoryWords(c.subject),
					amount: c.todayRoom,
					daysLeft: c.daysLeft,
				},
			};
	}
	return best?.room ?? null;
}
