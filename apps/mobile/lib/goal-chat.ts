import type { CreateGoal, GoalDrafts } from "@moosa/shared";
import { MAX_GOAL_CARDS } from "./onboarding/goals";

// Copy for changing goals by talking to Moosa: you say what you want, Moosa
// answers with goal cards drafted from your words (POST /api/goals/draft).

export const GREETING =
	"What would you like to change? You could add a goal, or tell me what isn't working with one you have.";

export const DRAFT_FAILED =
	"I couldn't shape that into a goal just now. You could send it again.";

/** Moosa's answer to a draft: a follow-up question, or up to three cards. */
export function draftReply(res: GoalDrafts | { followUp: string }): {
	text: string;
	suggestions: CreateGoal[];
} {
	if ("followUp" in res) return { text: res.followUp, suggestions: [] };
	const suggestions = res.goals.slice(0, MAX_GOAL_CARDS);
	const text =
		suggestions.length === 1
			? "Here's a goal from what you said. You could add it, or use it instead of one you have."
			: `Here are ${suggestions.length} goals from what you said. You could add one, or use it instead of one you have.`;
	return { text, suggestions };
}

/** Another goal fits only while there are fewer than three. */
export function canAdd(count: number): boolean {
	return count < MAX_GOAL_CARDS;
}

/** Moosa's line once a card is saved: added, or in place of an older goal. */
export function doneLine(title: string, replaced?: string): string {
	return replaced
		? `Done. “${title}” replaces “${replaced}”.`
		: `Done. “${title}” is one of your goals now.`;
}
