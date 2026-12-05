import { ASK_ABOUT_MAX, type AskAbout, type AskReason } from "@moosa/shared";
import {
	IMPULSE_CATEGORIES,
	LATE_NIGHT_IMPULSE_POINTS,
	OFF_GOAL_IMPULSE_POINTS,
} from "./constants";
import { dayOf, prepare } from "./days";
import { goalsContributor } from "./goals";
import type { ScoreInput } from "./types";

/**
 * "Before your score settles" (#65, #102): which of the reviewed day's
 * purchases Moosa asks about. Pure.
 *
 * The ask set ("three in all", decided in #102): the purchases the
 * Conscious choices rules penalised (off-goal, late-night), skipping
 * paused ones, ranked by their cost with no answer taken into account
 * (costliest, then the larger amount, then the earlier, then the id), at
 * most `max`. Answers never change the set: an answered purchase stays in
 * it and counts toward the three, so answering one never brings in a
 * fourth. Purchases outside the set are never asked and keep their cost.
 */
export type AskState = {
	/** The unanswered purchases of the set, in rank order. */
	askAbout: AskAbout[];
	/** Size of the set (0…max). */
	askTotal: number;
	/** Unanswered in the set (= askAbout.length). */
	askLeft: number;
};

/** The day's ask set, ranked; the same whatever has been answered. */
export function askSetFor(input: ScoreInput, max = ASK_ABOUT_MAX): AskAbout[] {
	// Rank before any answer: the user's kinds would soften costs and drop
	// answered purchases. Planned-by-Pause ids stay (they are not answers).
	const p = prepare({ ...input, purchaseContext: {} });
	const day = dayOf(p, input.date);
	const { offGoalIds } = goalsContributor(p, day);
	const costs = day.purchases.flatMap((x) => {
		if (x.reflection || x.said !== null) return [];
		const offGoal = offGoalIds.has(x.t.id);
		const impulse =
			x.category === null || IMPULSE_CATEGORIES.includes(x.category);
		const night = x.night && impulse && !day.exception;
		const cost =
			(offGoal ? -OFF_GOAL_IMPULSE_POINTS : 0) +
			(night ? -LATE_NIGHT_IMPULSE_POINTS : 0);
		if (cost === 0) return [];
		const reasons: AskReason[] = [
			...(offGoal ? (["off_goal"] as const) : []),
			...(night ? (["late_night"] as const) : []),
		];
		const item: AskAbout = {
			transactionId: x.t.id,
			merchant: x.t.merchantName ?? x.t.merchantRaw,
			amount: x.t.money,
			reason: reasons[0],
			reasons,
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

/**
 * The set split by answers: `answered` holds every answered purchase
 * (a note alone counts); a kind in `input.purchaseContext` counts too.
 */
export function askStateFor(
	input: ScoreInput,
	answered: ReadonlySet<string> = new Set(),
	max = ASK_ABOUT_MAX,
): AskState {
	const set = askSetFor(input, max);
	const kinds = input.purchaseContext ?? {};
	const askAbout = set.filter(
		(a) => !answered.has(a.transactionId) && !kinds[a.transactionId],
	);
	return { askAbout, askTotal: set.length, askLeft: askAbout.length };
}

/** The unanswered purchases of the day's ask set, in rank order. */
export function askAboutFor(
	input: ScoreInput,
	answered: ReadonlySet<string> = new Set(),
	max = ASK_ABOUT_MAX,
): AskAbout[] {
	return askStateFor(input, answered, max).askAbout;
}
