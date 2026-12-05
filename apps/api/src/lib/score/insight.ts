import type {
	ContributorKey,
	LearningProgress,
	ScoreContributorDetail,
	TodaysRoom,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { NEUTRAL } from "./constants";

const TRY_TOMORROW: Record<ContributorKey, { low: string; high: string }> = {
	goals: {
		low: "Check today's room before your first purchase.",
		high: "Do the same thing that kept your goals on track.",
	},
	spending_rhythm: {
		low: "Pick one purchase to skip or swap for something cheaper.",
		high: "Keep the same rhythm.",
	},
	conscious_choices: {
		low: "Give the next late or unplanned buy a short Pause first.",
		high: "Keep pausing before the purchases that matter.",
	},
	day_fit: {
		low: "On a day like that, plan the evening meal in advance.",
		high: "Plan busy days the same way.",
	},
};

/**
 * A deterministic placeholder insight from the top contributors. The API
 * (issue #10) rewrites it with the LLM, from the same breakdown only.
 */
export function placeholderInsight(
	contributors: ScoreContributorDetail[],
	room: TodaysRoom | null,
	currency: string,
): string {
	const ranked = contributors
		.filter((c) => c.value !== null)
		.map((c) => ({ c, impact: ((c.value as number) - NEUTRAL) * c.weight }))
		.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
	const roomText = room
		? ` Today's room for ${room.label}: ${formatMoney(Number(room.amount.amount), currency)}.`
		: "";
	if (ranked.length === 0 || Math.abs(ranked[0].impact) < 1)
		return `A typical day, close to your usual.${roomText}`;
	const top = ranked[0];
	const second = ranked[1];
	const tip = TRY_TOMORROW[top.c.key][top.impact < 0 ? "low" : "high"];
	const also =
		second && Math.abs(second.impact) >= 1
			? ` Also: ${second.c.reason.charAt(0).toLowerCase()}${second.c.reason.slice(1)}.`
			: "";
	return `${top.c.reason}.${also} Try tomorrow: ${tip}${roomText}`;
}

export function learningInsight(l: LearningProgress): string {
	const day = Math.min(l.daysCounted, l.daysNeeded);
	const purchasesLeft = l.purchasesNeeded - l.purchasesCounted;
	const more =
		purchasesLeft > 0
			? ` A few more purchases (${purchasesLeft}) and your first score is ready.`
			: "";
	return `Learning you, day ${day} of ${l.daysNeeded}.${more}`;
}
