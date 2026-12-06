/**
 * The rules behind a day's plan (#268): which goals an item touches, how
 * much room a limit has left, and the one change Moosa suggests. Pure; the
 * model only words what these decide.
 */

import type {
	Goal,
	Money,
	PlanGoal,
	PlanItem,
	PlanSuggestion,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { toTransaction } from "../patterns/rows";
import { type GoalPhrase, goalPhrases, matchGoals } from "../score/match";
import { weekdayIndex } from "../score/util";
import { BUSY_HOURS, FOOD_OUT } from "./compare";
import type { History, Spend } from "./estimate";

/** Smallest saving worth a suggestion, by currency; others use `default`. */
const MIN_SAVE: Record<string, number> = { HUF: 800, default: 3 };
export const minSave = (currency: string) =>
	MIN_SAVE[currency] ?? (MIN_SAVE.default as number);

export const PACK_LUNCH = "Pack lunch";

/**
 * Goals an item's usual spending counts toward: a goal is linked when more
 * than half of what was spent around the item's past times falls in it.
 */
export function goalLinks(
	matched: Spend[],
	goals: Goal[],
	phrases: Map<string, GoalPhrase> = goalPhrases(goals),
): string[] {
	const total = matched.reduce((s, x) => s + x.amount, 0);
	if (total <= 0) return [];
	const inGoal = new Map<string, number>();
	for (const s of matched)
		for (const id of matchGoals(toTransaction(s.row), goals, phrases).keys())
			inGoal.set(id, (inGoal.get(id) ?? 0) + s.amount);
	return [...inGoal]
		.filter(([, v]) => v / total > 0.5)
		.map(([id]) => id)
		.sort();
}

/** Goals a no-time spend touches, read from its title ("Lunch out"). */
export function titleGoalLinks(
	title: string,
	goals: Goal[],
	phrases: Map<string, GoalPhrase> = goalPhrases(goals),
): string[] {
	const pseudo = {
		id: "title",
		money: { amount: "0", currency: "HUF" },
		merchantRaw: title,
		merchantName: title,
		category: null,
		occurredAt: new Date(0).toISOString(),
		source: "manual" as const,
	};
	return [...matchGoals(pseudo, goals, phrases).keys()].sort();
}

/** The first day of a limit's period that holds `date` (week from Monday). */
export function periodStart(
	period: "day" | "week" | "month",
	date: string,
): string {
	if (period === "day") return date;
	if (period === "month") return `${date.slice(0, 8)}01`;
	const d = new Date(`${date}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() - weekdayIndex(date));
	return d.toISOString().slice(0, 10);
}

/** Room left on a limit goal for its period, before `date`. */
export function limitLeft(
	goal: Extract<Goal, { type: "limit" }>,
	h: History,
	date: string,
	phrases: Map<string, GoalPhrase> = goalPhrases([goal]),
): number {
	const start = periodStart(goal.period, date);
	let spent = 0;
	for (const [d, spends] of h.byDate) {
		if (d < start || d >= date) continue;
		for (const s of spends) {
			if (s.row.currency !== goal.cap.currency) continue;
			if (matchGoals(toTransaction(s.row), [goal], phrases).has(goal.id))
				spent += s.amount;
		}
	}
	return Math.max(0, Number(goal.cap.amount) - spent);
}

const amountOf = (m: Money | null) => (m ? Number(m.amount) : 0);

/** Every goal the plan touches, with what the plan puts toward it. */
export function planGoals(
	items: Pick<PlanItem, "goalIds" | "expected">[],
	goals: Goal[],
	h: History,
	date: string,
): PlanGoal[] {
	const out: PlanGoal[] = [];
	for (const g of goals) {
		const linked = items.filter((i) => i.goalIds.includes(g.id));
		if (!linked.length) continue;
		const expected = linked.reduce((s, i) => s + amountOf(i.expected), 0);
		const currency = linked[0]?.expected.currency ?? h.currency;
		out.push({
			goalId: g.id,
			words: g.originalWords,
			expected: { amount: String(expected), currency },
			left:
				g.type === "limit"
					? {
							amount: String(limitLeft(g, h, date)),
							currency: g.cap.currency,
						}
					: null,
			period: g.type === "limit" ? g.period : null,
		});
	}
	return out;
}

/** A goal about spending less on eating out or delivery. */
function foodOutGoal(goals: Goal[]): Goal | undefined {
	const phrases = goalPhrases(goals);
	return goals.find((g) => {
		const key =
			g.type === "limit"
				? `${g.id}:subject`
				: g.type === "swap"
					? `${g.id}:avoid`
					: null;
		const p = key ? phrases.get(key) : undefined;
		return !!p && [...p.categories].some((c) => FOOD_OUT.has(c));
	});
}

export type SuggestionCore = Omit<PlanSuggestion, "text" | "answer">;

/**
 * The one change for a planned day, or null:
 * 1. the goal-linked item (a limit or a swap) whose expected minus its low
 *    end saves the most: "plan the low end";
 * 2. else, on a busy day (BUSY_HOURS or more booked) with an eating-out
 *    goal, "Pack lunch" for 0, saving the usual lunch out.
 * Only when it saves at least `minSave`.
 */
export function pickSuggestion(input: {
	items: PlanItem[];
	goals: Goal[];
	bookedHours: number;
	lunch: number | null;
	currency: string;
}): SuggestionCore | null {
	const min = minSave(input.currency);
	const lowerable = new Set(
		input.goals
			.filter((g) => g.type === "limit" || g.type === "swap")
			.map((g) => g.id),
	);
	const lower = input.items
		.map((item) => {
			const goalId = item.goalIds.find((id) => lowerable.has(id));
			const low = item.estimate.low;
			if (!goalId || !low || low.currency !== item.expected.currency)
				return null;
			return {
				item,
				goalId,
				to: Number(low.amount),
				saves: Number(item.expected.amount) - Number(low.amount),
			};
		})
		.filter((x): x is NonNullable<typeof x> => !!x && x.saves >= min)
		.sort(
			(a, b) => b.saves - a.saves || a.item.title.localeCompare(b.item.title),
		)[0];
	if (lower)
		return {
			id: `lower:${lower.item.eventId ?? lower.item.id}`,
			goalId: lower.goalId,
			action: {
				type: "lower",
				itemId: lower.item.id,
				to: {
					amount: String(lower.to),
					currency: lower.item.expected.currency,
				},
			},
			saves: {
				amount: String(lower.saves),
				currency: lower.item.expected.currency,
			},
		};
	const food = foodOutGoal(input.goals);
	const packed = input.items.some(
		(i) => i.title.toLowerCase() === PACK_LUNCH.toLowerCase(),
	);
	if (
		food &&
		!packed &&
		input.bookedHours >= BUSY_HOURS &&
		input.lunch !== null &&
		input.lunch >= min
	)
		return {
			id: "add:pack_lunch",
			goalId: food.id,
			action: {
				type: "add",
				title: PACK_LUNCH,
				amount: { amount: "0", currency: input.currency },
			},
			saves: { amount: String(input.lunch), currency: input.currency },
		};
	return null;
}

/** The suggestion in rule words, when the model's are missing. */
export function suggestionRuleText(
	s: SuggestionCore,
	items: Pick<PlanItem, "id" | "title" | "expected">[],
): string {
	const saves = formatMoney(Number(s.saves.amount), s.saves.currency);
	if (s.action.type === "add")
		return `You could pack lunch and keep about ${saves}.`;
	const { itemId, to } = s.action;
	const item = items.find((i) => i.id === itemId);
	const name = item?.title ?? "this";
	return `You could plan ${formatMoney(Number(to.amount), to.currency)} for ${name} and keep about ${saves}.`;
}

/** The short line kept in the plan when a suggestion is taken. */
export function intentionOf(
	s: SuggestionCore,
	items: Pick<PlanItem, "id" | "title">[],
): string {
	if (s.action.type === "add") return s.action.title;
	const { itemId, to } = s.action;
	const title = items.find((i) => i.id === itemId)?.title ?? "Plan";
	return `${title}: ${formatMoney(Number(to.amount), to.currency)}`;
}
