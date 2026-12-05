import type { Goal } from "@moosa/shared";
import { type GoalPhrase, parsePhrase, phraseStrength } from "../score/match";
import type { DetectedPattern } from "./types";

type Covered = Pick<DetectedPattern, "category" | "evidence">;

/** The goal words that say what a goal holds back: a Limit's, a Swap's "instead of". */
const heldBack = (g: Goal): string | null =>
	g.type === "limit" ? g.subject : g.type === "swap" ? g.avoid : null;

function covers(phrase: GoalPhrase, p: Covered): boolean {
	if (phrase.categories.has(p.category) || phrase.exact === p.category)
		return true;
	// A goal on a brand ("KFC") covers a pattern whose purchases are all there.
	const bought = p.evidence.flatMap((e) => e.transactions);
	return (
		bought.length > 0 &&
		bought.every((t) => phraseStrength(phrase, t) === "strong")
	);
}

/**
 * The first goal that already looks after this pattern's spending, read the
 * way the score reads goal words (`score/match.ts`: synonyms, brands), so
 * "junk food" or "KFC" covers fast food. Null when none does.
 */
export function coveringGoalId(
	p: Covered,
	goals: readonly Goal[],
): string | null {
	for (const g of goals) {
		const words = heldBack(g);
		if (words && covers(parsePhrase(words), p)) return g.id;
	}
	return null;
}
