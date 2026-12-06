import type { GoalCheckIn, Money, TimelineItem } from "@moosa/shared";
import { checkInCard, formatMoney, sumMoney } from "@/lib/display";
import { moneyHref } from "./period-dates";

/**
 * Today's flow (#237): which one task card shows, and the one-line
 * summaries under the fold. Pure, so the order and the words are tested
 * without a phone.
 *
 * Every element on Today has one job:
 * - the score: how the day went, in one number;
 * - the why sentence: what moved it, naming a real purchase or goal;
 * - the task card: the one thing that teaches Moosa most right now, as
 *   one slim row (#315: the morning flow does the asking);
 * - Moosa's line: one specific step for today, or nothing;
 * - What shaped it, Your goals, the day's money: one row each, opened on
 *   a tap, for whoever wants more.
 */

/**
 * The task cards, most useful first. Only the first pending one shows.
 * "finish" (#315) is one slim row on Yesterday when the morning flow was
 * skipped: the purchases still waiting and how the day felt, filled in on
 * the flow's own step. "day" is the same kind of row for today's purchases
 * (#265). Every other question lives in the deck, from Money.
 */
export const TASK_ORDER = ["finish", "day", "week", "trained"] as const;
export type TaskKey = (typeof TASK_ORDER)[number];

export type TaskState = Record<TaskKey, boolean>;

/** The pending tasks, in the fixed order. */
export function pendingTasks(state: TaskState): TaskKey[] {
	return TASK_ORDER.filter((k) => state[k]);
}

/**
 * The task on screen: the one already showing while it still holds the
 * place (a run that hasn't ended, a check-in being filled in), otherwise
 * the first pending one. Answered, the next one comes; never a pile.
 */
export function currentTask(
	pending: readonly TaskKey[],
	held: TaskKey | null,
	holding: (key: TaskKey) => boolean,
): TaskKey | null {
	if (held && (pending.includes(held) || holding(held))) return held;
	return pending[0] ?? null;
}

const STATUS_ORDER: Record<string, number> = {
	over_cap: 0,
	over_pace: 1,
	slipping: 1,
	on_pace: 2,
	on_track: 2,
	under_pace: 3,
	no_data: 4,
	untracked: 5,
};

/** The goal that needs the most attention: over its limit or slipping first. */
export function leadGoal(checkIns: readonly GoalCheckIn[]): GoalCheckIn | null {
	return (
		[...checkIns].sort(
			(a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9),
		)[0] ?? null
	);
}

/**
 * One line for the goals row: the lead goal's figure ("8 200 Ft of
 * 15 000 Ft this week"), then how many more goals there are.
 */
export function goalsLine(
	checkIns: readonly GoalCheckIn[],
	dayLabel: string,
): string | null {
	const lead = leadGoal(checkIns);
	if (!lead) return null;
	const card = checkInCard(lead, dayLabel);
	const figure = card.headline
		? `${card.headline.value}\u00A0${card.headline.unit} ${card.headline.note}`
		: card.status.label.toLowerCase();
	const head = `${card.title}: ${figure}`;
	const more = checkIns.length - 1;
	return more > 0 ? `${head}, and ${more} more` : head;
}

/** The money row's line: the day's everyday purchases, then the month when Moosa has a budget. */
export function moneyLine(
	timeline: readonly TimelineItem[],
	month: { left: Money; over: boolean } | null,
): string {
	const everyday = timeline.filter((t) => !t.fixedCost);
	const total = sumMoney(everyday.map((t) => t.money));
	const day =
		everyday.length === 0 || !total
			? "No everyday purchases"
			: `${everyday.length} ${everyday.length === 1 ? "purchase" : "purchases"}, ${formatMoney(total)}`;
	if (!month) return day;
	return `${day}\n${formatMoney(month.left)} ${month.over ? "over" : "left"} this month`;
}

/** The money row's title, for the day on screen. */
export function moneyTitle(dayLabel: string): string {
	return `${dayLabel}'s money`;
}

/** Where the money row goes: the Money tab on that day (#238). */
export const historyHref = (date: string) => moneyHref({ date });

/**
 * Moosa's step for today, from the insight's "Try tomorrow:" part. Only
 * for Yesterday (it is today's step) and Today (tomorrow's); an older
 * day's step is past, so there is none.
 */
export function moosaStep(
	tip: string | null,
	day: "Yesterday" | "Today" | "older",
): { label: string; text: string } | null {
	if (!tip || day === "older") return null;
	const text = tip.charAt(0).toUpperCase() + tip.slice(1);
	return { label: day === "Yesterday" ? "For today" : "For tomorrow", text };
}

/** Moosa's own messages stay on Today for a day and a half, then the step takes over again. */
export const MOOSA_FRESH_MS = 36 * 60 * 60 * 1000;

export function isFresh(createdAt: string, now = Date.now()): boolean {
	const at = Date.parse(createdAt);
	return Number.isFinite(at) && now - at <= MOOSA_FRESH_MS;
}
