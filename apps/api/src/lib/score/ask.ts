import {
	ASK_ABOUT_MAX,
	type AskAbout,
	type AskReason,
	type PurchaseContextKind,
} from "@moosa/shared";
import {
	IMPULSE_CATEGORIES,
	LATE_NIGHT_IMPULSE_POINTS,
	OFF_GOAL_IMPULSE_POINTS,
	SCORE_TIME_ZONE,
} from "./constants";
import { dayOf, prepare } from "./days";
import { goalsContributor } from "./goals";
import type { ScoreInput } from "./types";
import { localParts } from "./util";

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

/** A penalised purchase of the day, with its cost before any answer. */
export type Penalised = {
	item: AskAbout;
	/** Points it costs with no answer, as a positive number. */
	cost: number;
	amount: number;
	at: string;
	/** Category key (`categoryKey`), null when none. */
	category: string | null;
};

/**
 * The day's purchases that Conscious choices penalises (off-goal,
 * late-night impulse), before any answer and before any hard-day decision
 * (#145), leaving out purchases made after a Pause. Unranked.
 */
export function penalisedFor(input: ScoreInput): Penalised[] {
	// Before any answer: the user's kinds would soften costs and drop
	// answered purchases. Planned-by-Pause ids stay (they are not answers).
	const p = prepare({ ...input, purchaseContext: {}, hardDay: undefined });
	const day = dayOf(p, input.date);
	const { offGoalIds } = goalsContributor(p, day);
	return day.purchases.flatMap((x) => {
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
		return [
			{
				item,
				cost,
				amount: x.amount,
				at: x.t.occurredAt,
				category: x.category,
			},
		];
	});
}

/**
 * The day's ask set, ranked; the same whatever has been answered. #145: a
 * purchase Moosa excused as a hard day (`hardDay` band "excuse") is not in
 * it (there is nothing to ask), and one it is unsure about (band "ask")
 * carries `suggest: "rough_day"`. Both come from stored decisions, never
 * from answers, so answering still never changes the set.
 */
export function askSetFor(input: ScoreInput, max = ASK_ABOUT_MAX): AskAbout[] {
	const marks = input.hardDay ?? {};
	return penalisedFor(input)
		.filter((c) => marks[c.item.transactionId]?.band !== "excuse")
		.sort(
			(a, b) =>
				b.cost - a.cost ||
				b.amount - a.amount ||
				a.at.localeCompare(b.at) ||
				a.item.transactionId.localeCompare(b.item.transactionId),
		)
		.slice(0, max)
		.map((c) => {
			if (marks[c.item.transactionId]?.band === "ask")
				return {
					...c.item,
					suggest: "rough_day" as const,
					suggestWhy: "hard_day" as const,
				};
			const usual = usualKind(input, c.category);
			return usual
				? { ...c.item, suggest: usual, suggestWhy: "usual" as const }
				: c.item;
		});
}

/** At least this many earlier answers for a category, and this share, make a guess (#235). */
export const USUAL_MIN_ANSWERS = 2;
export const USUAL_MIN_SHARE = 0.6;

/**
 * #235: the answer the user gave most for purchases of this category on
 * earlier days, when it is clearly their usual. Earlier days only, so
 * answering today never changes the guess.
 */
export function usualKind(
	input: ScoreInput,
	category: string | null,
): PurchaseContextKind | null {
	if (!category) return null;
	const kinds = input.purchaseContext ?? {};
	const counts = new Map<PurchaseContextKind, number>();
	let total = 0;
	for (const t of input.transactions) {
		const kind = kinds[t.id];
		if (!kind || t.category !== category) continue;
		if (
			localParts(t.occurredAt, input.timeZone ?? SCORE_TIME_ZONE).date >=
			input.date
		)
			continue;
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
		total++;
	}
	const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
	if (!best || total < USUAL_MIN_ANSWERS) return null;
	return best[1] / total >= USUAL_MIN_SHARE ? best[0] : null;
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
