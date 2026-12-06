import {
	type CreateGoal,
	type Goal,
	type GoalDrafts,
	MOOSA_SENDER_ID,
	parseGoalChat,
} from "@moosa/shared";
import { type InboxMessage, SEPARATOR_GAP_MS } from "./inbox";
import { MAX_GOAL_CARDS } from "./onboarding/goals";

export const swapPick: { current: ((old: Goal) => void) | null } = {
	current: null,
};

export const GREETING =
	"What would you like to change? You could add a goal, or tell me what isn't working with one you have.";

export const DRAFT_FAILED =
	"I couldn't shape that into a goal just now. You could send it again.";

/** Moosa's answer to a draft: a follow-up question, or up to three cards. */
export function draftReply(
	res: (GoalDrafts & { body?: string }) | { followUp: string },
): {
	text: string;
	suggestions: CreateGoal[];
} {
	if ("followUp" in res) return { text: res.followUp, suggestions: [] };
	const suggestions = res.goals.slice(0, MAX_GOAL_CARDS);
	return { text: res.body ?? "", suggestions };
}

/** Another goal fits only while there are fewer than three. */
export function canAdd(count: number): boolean {
	return count < MAX_GOAL_CARDS;
}

/**
 * Moosa's line once a card is saved: added, or in place of an older goal. A
 * saving goal says it is one (#227).
 */
export function doneLine(
	title: string,
	replaced?: string,
	saving?: boolean,
): string {
	if (saving)
		return replaced
			? `Done. New saving goal: ${title}. It replaces “${replaced}”.`
			: `Done. New saving goal: ${title}.`;
	return replaced
		? `Done. “${title}” replaces “${replaced}”.`
		: `Done. “${title}” is one of your goals now.`;
}

export type GoalThreadItem = {
	key: string;
	seq: number;
	kind: "you" | "drafts" | "follow_up" | "done";
	text: string;
	cards?: { card: CreateGoal; used: boolean }[];
	live?: boolean;
	time?: string;
};

export function goalThreadItems(
	messages: InboxMessage[],
	userId: string | undefined,
): GoalThreadItem[] {
	const seen = new Set<number>();
	const items: GoalThreadItem[] = [];
	for (const m of [...messages].sort((a, b) => a.seq - b.seq)) {
		if (seen.has(m.seq)) continue;
		seen.add(m.seq);
		const key = String(m.seq);
		const timed = m.time === undefined ? {} : { time: m.time };
		const parsed = parseGoalChat(m.content);
		if (userId !== undefined && m.senderId === userId) {
			if (parsed?.type === "goal_used") {
				items.push({
					key,
					seq: m.seq,
					kind: "done",
					text: doneLine(parsed.title, parsed.replaced, parsed.saving),
					...timed,
				});
				const drafts = items.find(
					(i) => i.kind === "drafts" && i.seq === parsed.seq,
				);
				const slot = drafts?.cards?.[parsed.card];
				if (slot) slot.used = true;
			} else {
				items.push({ key, seq: m.seq, kind: "you", text: m.content, ...timed });
			}
		} else if (m.senderId === MOOSA_SENDER_ID) {
			if (parsed?.type === "goal_drafts") {
				const { text, suggestions } = draftReply(parsed);
				items.push({
					key,
					seq: m.seq,
					kind: "drafts",
					text,
					cards: suggestions.map((card) => ({ card, used: false })),
					...timed,
				});
			} else if (parsed?.type === "goal_follow_up") {
				items.push({
					key,
					seq: m.seq,
					kind: "follow_up",
					text: parsed.body,
					...timed,
				});
			}
		}
	}
	const newest = Math.max(
		-1,
		...items.filter((i) => i.kind === "drafts").map((i) => i.seq),
	);
	for (const i of items) if (i.kind === "drafts") i.live = i.seq === newest;
	return items;
}

export function awaitingReply(
	items: GoalThreadItem[],
	ackSeq: number | null,
): boolean {
	if (ackSeq === null) return false;
	return !items.some(
		(i) => (i.kind === "drafts" || i.kind === "follow_up") && i.seq > ackSeq,
	);
}

export function isStale(items: GoalThreadItem[], now: Date): boolean {
	if (items.length === 0) return true;
	const last = items[items.length - 1];
	if (last?.time === undefined) return false;
	const at = Date.parse(last.time);
	if (Number.isNaN(at)) return false;
	return now.getTime() - at >= SEPARATOR_GAP_MS;
}
