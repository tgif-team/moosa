import {
	type CreateGoal,
	categoryWords,
	createGoalSchema,
	MOOSA_SENDER_ID,
	parseMoosaCard,
} from "@moosa/shared";
import { goalHash } from "./inbox";
import { type CardErrors, cardErrors, cleanCard } from "./onboarding/goals";

// Pure helpers for editing a goal Moosa drafted on a card (#236): which goal
// a card drafted, which edit the user last sent, and turning the editor's
// card back into the goal to send.

type Message = { seq: number; senderId: string; content: string };

/** The goal a goal_add or goal_update card at `seq` drafted, else null. */
export function draftGoal(
	messages: readonly Message[],
	seq: number,
): CreateGoal | null {
	const m = messages.find(
		(x) => x.seq === seq && x.senderId === MOOSA_SENDER_ID,
	);
	const card = m ? parseMoosaCard(m.content) : null;
	if (card?.type !== "proposal" || card.undoes !== undefined) return null;
	const a = card.action;
	return a.type === "goal_add" || a.type === "goal_update" ? a.goal : null;
}

/** The edited goal the user last confirmed the card at `seq` with, if any. */
export function sentGoal(
	messages: readonly Message[],
	seq: number,
	userId: string | undefined,
): CreateGoal | null {
	if (userId === undefined) return null;
	// The latest confirm of this card counts: a plain one after an edit means
	// the user went back to the draft.
	let latest: { seq: number; goal: unknown } | null = null;
	for (const m of messages) {
		if (m.senderId !== userId || (latest && m.seq < latest.seq)) continue;
		const c = parseMoosaCard(m.content);
		if (c?.type === "confirm" && c.seq === seq)
			latest = { seq: m.seq, goal: c.goal };
	}
	const goal = createGoalSchema.safeParse(latest?.goal);
	return goal.success ? goal.data : null;
}

const words = (key: string) => categoryWords(key);
const same = (typed: string, key: string) =>
	typed.trim().toLowerCase() === words(key).toLowerCase();

/** The goal as the editor shows it: category keys as words ("fast food"). */
export function forEditing(goal: CreateGoal): CreateGoal {
	if (goal.type === "limit") return { ...goal, subject: words(goal.subject) };
	if (goal.type === "swap")
		return { ...goal, avoid: words(goal.avoid), prefer: words(goal.prefer) };
	return goal;
}

/**
 * The editor's card as a goal to save: trimmed, whole amounts, and a field
 * the user left as it was keeps the draft's category key.
 */
export function fromEditing(edited: CreateGoal, draft: CreateGoal): CreateGoal {
	const g = cleanCard(edited);
	if (
		g.type === "limit" &&
		draft.type === "limit" &&
		same(g.subject, draft.subject)
	)
		return { ...g, subject: draft.subject };
	if (g.type === "swap" && draft.type === "swap")
		return {
			...g,
			avoid: same(g.avoid, draft.avoid) ? draft.avoid : g.avoid,
			prefer: same(g.prefer, draft.prefer) ? draft.prefer : g.prefer,
		};
	return g;
}

/**
 * What saving the editor sends: the inline errors when something is missing,
 * else the goal to confirm with (undefined when it is the draft unchanged,
 * so a plain confirm goes).
 */
export function editToSend(
	edited: CreateGoal,
	draft: CreateGoal,
	today: string,
): { errors: CardErrors } | { goal: CreateGoal | undefined } {
	const errors = cardErrors(edited, today);
	if (Object.keys(errors).length > 0) return { errors };
	const goal = fromEditing(edited, draft);
	return {
		goal: goalHash(goal) === goalHash(cleanCard(draft)) ? undefined : goal,
	};
}
