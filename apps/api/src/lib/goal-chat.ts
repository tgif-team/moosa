import { localDate } from "@moosa/db";
import {
	GOAL_CHAT_MAX,
	type GoalDraftsMessage,
	type GoalFollowUp,
	MOOSA_SENDER_ID,
	parseGoalChat,
} from "@moosa/shared";
import { draftGoals, FOLLOW_UP } from "./goal-draft";
import {
	fetchThread,
	type HistoryTurn,
	recentHistory,
	recentQuestions,
	type ThreadMessage,
} from "./moosa/ask";

export const GOAL_LIMIT = 30;
export const GOAL_THREAD = 100;
export const GOAL_HISTORY_GAP_MS = 15 * 60_000;
export const GOAL_BUSY = "That's a lot at once. Give me a few minutes.";
export const GOAL_TOO_LONG = "That's a long one. Can you say it in a sentence?";

export type GoalChatDeps = {
	thread: (userId: string) => Promise<ThreadMessage[]>;
	draft: typeof draftGoals;
	deliver: (userId: string, content: string) => Promise<unknown>;
};

const defaults: GoalChatDeps = {
	thread: async (userId) => {
		const { goalRoomId } = await import("../dotwire");
		return fetchThread(userId, goalRoomId(userId), GOAL_THREAD);
	},
	draft: draftGoals,
	deliver: async (userId, content) => {
		const { dotwire, goalRoomId } = await import("../dotwire");
		const roomId = goalRoomId(userId);
		await dotwire.addRoomMembers(roomId, [userId, MOOSA_SENDER_ID]);
		return dotwire.sendAsUser(roomId, MOOSA_SENDER_ID, content);
	},
};

export function goalTurn(m: ThreadMessage, userId: string): HistoryTurn | null {
	const parsed = parseGoalChat(m.content);
	if (m.senderId === userId) {
		return parsed?.type === "goal_used"
			? null
			: { from: "user", text: m.content };
	}
	if (m.senderId !== MOOSA_SENDER_ID) return null;
	if (parsed?.type === "goal_drafts")
		return {
			from: "moosa",
			text: JSON.stringify(
				parsed.goals.map(({ originalWords, ...rest }) => rest),
			),
		};
	if (parsed?.type === "goal_follow_up")
		return { from: "moosa", text: parsed.body };
	return null;
}

const followUp = (body: string): GoalFollowUp => ({
	type: "goal_follow_up",
	body: body.slice(0, 600),
});

export async function replyInGoalChat(
	userId: string,
	content: string,
	deps: Partial<GoalChatDeps> = {},
	at: Date = new Date(),
	seq?: number,
): Promise<GoalDraftsMessage | GoalFollowUp | null> {
	const d: GoalChatDeps = { ...defaults, ...deps };
	const text = content.trim();
	if (!text) return null;
	if (parseGoalChat(text)?.type === "goal_used") return null;
	let reply: GoalDraftsMessage | GoalFollowUp;
	let outcome: string;
	try {
		const thread = await d.thread(userId);
		const counted = thread.filter(
			(m) =>
				!(
					m.senderId === userId &&
					parseGoalChat(m.content)?.type === "goal_used"
				),
		);
		if (recentQuestions(counted, userId, at) > GOAL_LIMIT) {
			reply = followUp(GOAL_BUSY);
			outcome = "busy";
		} else if (text.length > GOAL_CHAT_MAX) {
			reply = followUp(GOAL_TOO_LONG);
			outcome = "too_long";
		} else {
			const history = recentHistory(
				thread,
				userId,
				at,
				seq,
				goalTurn,
				GOAL_HISTORY_GAP_MS,
			);
			const result = await d.draft(text, localDate(at), history);
			if ("goals" in result) {
				reply = {
					type: "goal_drafts",
					goals: result.goals,
					...(result.body && { body: result.body.slice(0, 600) }),
				};
				outcome = "drafts";
			} else {
				reply = followUp(result.followUp);
				outcome = "follow_up";
			}
		}
	} catch {
		reply = followUp(FOLLOW_UP);
		outcome = "failed";
	}
	console.info("[goals] chat", outcome);
	try {
		await d.deliver(userId, JSON.stringify(reply));
	} catch {
		console.warn("[goals] chat undelivered");
	}
	return reply;
}

export function goalChatLater(
	userId: string,
	content: string,
	seq?: number,
): void {
	void replyInGoalChat(userId, content, {}, new Date(), seq);
}
