import { categoryWords, type PurchaseContextKind } from "@moosa/shared";
import { formatMoney } from "../money";
import {
	CONSCIOUS_COST_FACTOR,
	IMPULSE_CATEGORIES,
	LATE_NIGHT_IMPULSE_POINTS,
	NEUTRAL,
	OFF_GOAL_IMPULSE_POINTS,
	PAUSE_CONTINUED_FITTING_POINTS,
	PAUSE_LEFT_POINTS,
	PLANNED_PURCHASE_POINTS,
	REFLECTION_AMOUNT_TOLERANCE,
	ROUGH_DAY_PENALTY_FACTOR,
} from "./constants";
import {
	categoryKey,
	type DayData,
	PLANNED_KINDS,
	type Prepared,
	type Purchase,
} from "./days";
import { merchantWords } from "./insight";
import type { ContributorResult } from "./types-internal";
import { clamp, sum } from "./util";

type Event = { points: number; reason: string; ids: string[] };

const pretty = (c: string | null) => (c ? categoryWords(c) : "a purchase");

/**
 * Conscious choices (20%): how the day's decisions were made.
 * Leaving after a Pause is a clear plus; continuing with a written reason
 * costs half of an off-goal impulse; purchases marked as planned count as
 * conscious; unplanned late-night impulse buys cost points. What the user
 * said was going on (#65, purchase context) softens a purchase's costs.
 * Left out when none of these happened.
 */
export function consciousChoices(
	p: Prepared,
	day: DayData,
	offGoalIds: Set<string>,
): ContributorResult {
	const events: Event[] = [];
	const linked = new Map(
		day.purchases.filter((x) => x.reflection).map((x) => [x.reflection, x]),
	);

	const cancelled = new Set<unknown>();
	const usedPurchases = new Set<unknown>();
	const usedContinued = new Set<unknown>();
	const near = (amount: number, total: number) =>
		Math.abs(amount - total) <= total * REFLECTION_AMOUNT_TOLERANCE;
	for (const r of day.reflections) {
		if (r.decision !== "left" || !r.total) continue;
		const total = Number(r.total.amount);
		const key = categoryKey(r.category);
		const later = day.reflections.find(
			(c) =>
				c.decision === "continued" &&
				!usedContinued.has(c) &&
				c.reflectedAt > r.reflectedAt &&
				categoryKey(c.category) === key &&
				c.total &&
				near(Number(c.total.amount), total),
		);
		if (later) {
			usedContinued.add(later);
			cancelled.add(r);
			continue;
		}
		const bought = day.purchases.find(
			(x) =>
				!x.reflection &&
				!usedPurchases.has(x) &&
				x.category === key &&
				near(x.amount, total),
		);
		if (bought) {
			usedPurchases.add(bought);
			cancelled.add(r);
		}
	}

	for (const r of day.reflections) {
		const total = r.total
			? ` (${formatMoney(Number(r.total.amount), p.currency)})`
			: "";
		if (r.decision === "left") {
			if (cancelled.has(r)) {
				events.push({
					points: 0,
					reason: `Came back for ${pretty(r.category)} later`,
					ids: [],
				});
				continue;
			}
			events.push({
				points: PAUSE_LEFT_POINTS,
				reason: `Left ${pretty(r.category)}${total} after a Pause`,
				ids: [],
			});
			continue;
		}
		const purchase = linked.get(r);
		const ids = purchase ? [purchase.t.id] : [];
		const offGoal =
			r.alignment === "off_goal" || (purchase && offGoalIds.has(purchase.t.id));
		events.push(
			offGoal
				? {
						points: OFF_GOAL_IMPULSE_POINTS * CONSCIOUS_COST_FACTOR,
						reason: `Paused and gave a reason before ${pretty(r.category)}${total}`,
						ids,
					}
				: {
						points: PAUSE_CONTINUED_FITTING_POINTS,
						reason: `Paused and went ahead with ${pretty(r.category)}${total}`,
						ids,
					},
		);
	}

	// Purchase context (#65) can only soften: the value never drops below the
	// day with no answers, and never rises above the day where every answered
	// purchase counted as planned.
	const purchases = day.purchases.filter((x) => !x.reflection);
	const scoreOf = (es: Event[]) =>
		es.length === 0
			? null
			: clamp(NEUTRAL + sum(es.map((e) => e.points)), 0, 100);
	const asSaid = purchases.flatMap((x) =>
		purchaseEvents(p, day, offGoalIds, x, x.said),
	);
	const floor = scoreOf([
		...events,
		...purchases.flatMap((x) => purchaseEvents(p, day, offGoalIds, x, null)),
	]);
	const ceiling = scoreOf([
		...events,
		...purchases.flatMap((x) =>
			purchaseEvents(p, day, offGoalIds, x, x.said ? "planned" : null),
		),
	]);
	events.push(...asSaid);

	if (events.length === 0)
		return {
			key: "conscious_choices",
			value: null,
			reason: "No Pauses, planned or impulse buys",
			transactionIds: [],
		};
	const lead = [...events].sort(
		(a, b) => Math.abs(b.points) - Math.abs(a.points),
	)[0];
	const others = events.length - 1;
	const more =
		others > 0 ? `, and ${others} more choice${others === 1 ? "" : "s"}` : "";
	const value = Math.min(
		Math.max(scoreOf(events) ?? NEUTRAL, floor ?? 0),
		ceiling ?? 100,
	);
	return {
		key: "conscious_choices",
		value,
		reason: `${lead.reason}${more}`,
		transactionIds: [...new Set(events.flatMap((e) => e.ids))],
	};
}

const SAID_PLANNED_WORDS: Partial<Record<PurchaseContextKind, string>> = {
	planned: "planned",
	needed: "needed",
};

/**
 * A purchase in words, always with the shop (#266): "fast food at KFC
 * (2 490 Ft)", or "purchase at KFC (1 Ft)" when it has no category, so a
 * reason never reads "Late-night a purchase".
 */
function purchaseWords(x: Purchase, currency: string) {
	const at = `at ${merchantWords(x.t)} (${formatMoney(x.amount, currency)})`;
	const what = x.category ? categoryWords(x.category) : null;
	return {
		/** "fast food at KFC (…)" or "a purchase at KFC (…)". */
		plain: what ? `${what} ${at}` : `a purchase ${at}`,
		/** With a leading adjective: "Late-night fast food …", "A late-night purchase …". */
		with: (adjective: string) =>
			what
				? `${adjective[0].toUpperCase()}${adjective.slice(1)} ${what} ${at}`
				: `${/^[aeiou]/i.test(adjective) ? "An" : "A"} ${adjective} purchase ${at}`,
	};
}

/**
 * One unpaused purchase's points, from code only (#65; the AI never sets
 * points). Planned, needed and treat: the costs go and it earns
 * PLANNED_PURCHASE_POINTS. Rough day: the off-goal and late-night costs are
 * halved, no bonus. Impulse or no answer: the usual costs.
 */
function purchaseEvents(
	p: Prepared,
	day: DayData,
	offGoalIds: Set<string>,
	x: Purchase,
	said: PurchaseContextKind | null,
): Event[] {
	const words = purchaseWords(x, p.currency);
	const planned = said !== null && PLANNED_KINDS.includes(said);
	if (planned)
		return [
			{
				points: PLANNED_PURCHASE_POINTS,
				reason: x.fine
					? `Fine for you (${x.fine}): ${words.plain}`
					: said === "treat"
						? `A treat on purpose: ${words.plain}`
						: words.with(SAID_PLANNED_WORDS[said] ?? "planned"),
				ids: [x.t.id],
			},
		];
	const rough = said === "rough_day";
	const factor = rough ? ROUGH_DAY_PENALTY_FACTOR : 1;
	const tail = !rough
		? ""
		: x.auto
			? `, softened for a demanding day: ${x.auto}`
			: ", softened for a rough day";
	const events: Event[] = [];
	if (offGoalIds.has(x.t.id))
		events.push({
			points: OFF_GOAL_IMPULSE_POINTS * factor,
			reason: `${words.with("unplanned")} against a goal${tail}`,
			ids: [x.t.id],
		});
	const impulse =
		x.category === null || IMPULSE_CATEGORIES.includes(x.category);
	if (x.night && impulse && !day.exception)
		events.push({
			points: LATE_NIGHT_IMPULSE_POINTS * factor,
			reason: `${words.with("late-night")}${tail}`,
			ids: [x.t.id],
		});
	return events;
}
