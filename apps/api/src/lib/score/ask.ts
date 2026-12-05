import { ASK_ABOUT_MAX, type AskAbout } from "@moosa/shared";
import {
	IMPULSE_CATEGORIES,
	LATE_NIGHT_IMPULSE_POINTS,
	OFF_GOAL_IMPULSE_POINTS,
} from "./constants";
import { dayOf, prepare } from "./days";
import { goalsContributor } from "./goals";
import type { ScoreInput } from "./types";

/**
 * "Before your score settles" (#65): the reviewed day's purchases that the
 * Conscious choices rules penalised (off-goal, late-night), costliest first,
 * skipping paused ones and any the user already answered. Pure.
 */
export function askAboutFor(
	input: ScoreInput,
	answered: ReadonlySet<string> = new Set(),
	max = ASK_ABOUT_MAX,
): AskAbout[] {
	const p = prepare(input);
	const day = dayOf(p, input.date);
	const { offGoalIds } = goalsContributor(p, day);
	const costs = day.purchases.flatMap((x) => {
		if (x.reflection || x.said !== null || answered.has(x.t.id)) return [];
		const offGoal = offGoalIds.has(x.t.id);
		const impulse =
			x.category === null || IMPULSE_CATEGORIES.includes(x.category);
		const night = x.night && impulse && !day.exception;
		const cost =
			(offGoal ? -OFF_GOAL_IMPULSE_POINTS : 0) +
			(night ? -LATE_NIGHT_IMPULSE_POINTS : 0);
		if (cost === 0) return [];
		const item: AskAbout = {
			transactionId: x.t.id,
			merchant: x.t.merchantName ?? x.t.merchantRaw,
			amount: x.t.money,
			reason: offGoal ? "off_goal" : "late_night",
		};
		return [{ item, cost, amount: x.amount, at: x.t.occurredAt }];
	});
	return costs
		.sort(
			(a, b) =>
				b.cost - a.cost ||
				b.amount - a.amount ||
				a.at.localeCompare(b.at) ||
				a.item.transactionId.localeCompare(b.item.transactionId),
		)
		.slice(0, max)
		.map((c) => c.item);
}
