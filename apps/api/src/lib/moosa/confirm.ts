import {
	type CreateGoal,
	categoryWords,
	type Goal,
	MOOSA_PROPOSAL_TTL_MS,
	MOOSA_SENDER_ID,
	type MoosaCard,
	type MoosaProposal,
	type MoosaResult,
	moosaProposalSchema,
	moosaResultSchema,
	parseMoosaCard,
} from "@moosa/shared";
import { addGoal, MAX_GOALS, removeGoal, updateGoal } from "../goals";
import { patternService } from "../patterns/default";
import { getUserGoals } from "../pause/goals";
import { CHAT_CONTEXT_CLOSED_MESSAGE } from "../purchase-context/rules";
import { savePurchaseContext } from "../purchase-context/service";
import { dayAfterAnswer } from "../review/after-answer";
import { todayIn } from "../review/dates";
import { ASK_ONLY_GOAL, goalCards, goalLine } from "./act";
import type { ThreadMessage } from "./ask";
import { deliverAsMoosa } from "./deliver";
import { dayLabel } from "./purchases";
import { refreshLater } from "./refresh";

export const CARD_GONE = "I can't find that card any more.";
export const CARD_SUPERSEDED =
	"That card is from an earlier question. Ask me again.";
export const CARD_EXPIRED = "That card has expired. Ask me again.";
export const ACT_FAILED = "That didn't go through. Try again.";
export const PURCHASE_GONE = "I can't find that purchase any more.";
export const GOAL_GONE = "I can't find that goal any more.";
export const PATTERN_GONE = "I can't find that pattern any more.";
export const GOALS_FULL = "You already have three goals. Remove one first.";

export type Ran = { ok: boolean; body: string; followUps?: MoosaCard[] };

export type RunDeps = {
	saveContext: typeof savePurchaseContext;
	dayAfter: typeof dayAfterAnswer;
	now: () => Date;
	goals: (userId: string) => Promise<Goal[]>;
	addGoal: typeof addGoal;
	updateGoal: typeof updateGoal;
	removeGoal: typeof removeGoal;
	verdict: (
		userId: string,
		id: string,
		verdict: "yes" | "tweak" | "fine",
	) => Promise<{ draft: CreateGoal | null; what?: string } | null>;
};

export async function runAction(
	userId: string,
	card: MoosaProposal,
	deps: Partial<RunDeps> = {},
): Promise<Ran> {
	const d: RunDeps = {
		saveContext: savePurchaseContext,
		dayAfter: dayAfterAnswer,
		now: () => new Date(),
		goals: getUserGoals,
		addGoal,
		updateGoal,
		removeGoal,
		verdict: async (u, id, v) => {
			const r =
				v === "fine"
					? { ...(await patternService.verdict(u, id, v)), draft: null }
					: await patternService.draft(u, id);
			if (!r?.pattern) return null;
			// #197: the line names the pattern from its data, not the card title.
			const { category, situation } = r.pattern;
			return {
				draft: r.draft,
				what: `${categoryWords(category)} on ${situation.label}`,
			};
		},
		...deps,
	};
	const action = card.action;
	if (action.type === "purchase_context") {
		if (action.kind === null) return { ok: false, body: ACT_FAILED };
		const saved = await d.saveContext(
			userId,
			action.transactionId,
			{ kind: action.kind, note: action.note },
			"chat",
		);
		if (!saved.ok)
			return {
				ok: false,
				body:
					saved.status === 400 ? CHAT_CONTEXT_CLOSED_MESSAGE : PURCHASE_GONE,
			};
		let body = `Saved. ${card.title}: ${card.detail}.`;
		const now = d.now();
		const today = todayIn(now);
		if (saved.date < today) {
			try {
				const after = await d.dayAfter(userId, saved.date, now);
				if (after.score !== null && after.score !== undefined) {
					const day = dayLabel(saved.date, today);
					body += ` ${day.charAt(0).toUpperCase()}${day.slice(1)}'s score is now ${after.score}.`;
				}
			} catch {}
		}
		return { ok: true, body };
	}
	if (action.type === "goal_add") {
		if ((await d.goals(userId)).length >= MAX_GOALS)
			return { ok: false, body: GOALS_FULL };
		await d.addGoal(userId, action.goal);
		return {
			ok: true,
			body: `Done. \u201c${goalLine(action.goal)}\u201d is one of your goals now.`,
		};
	}
	if (action.type === "goal_update") {
		const updated = await d.updateGoal(userId, action.goalId, action.goal);
		if (!updated) return { ok: false, body: GOAL_GONE };
		return {
			ok: true,
			body: `Done. Your goal now reads: ${goalLine(action.goal)}.`,
		};
	}
	if (action.type === "goal_remove") {
		const all = await d.goals(userId);
		if (all.length <= 1) return { ok: false, body: ASK_ONLY_GOAL };
		const goal = all.find((g) => g.id === action.goalId);
		if (!goal || !(await d.removeGoal(userId, action.goalId)))
			return { ok: false, body: GOAL_GONE };
		return { ok: true, body: `Removed \u201c${goalLine(goal)}\u201d.` };
	}
	if (action.type === "pattern_answer") {
		if (action.verdict === "none") return { ok: false, body: ACT_FAILED };
		const answered = await d.verdict(userId, action.patternId, action.verdict);
		if (!answered) return { ok: false, body: PATTERN_GONE };
		if (action.verdict === "fine" || !answered.draft)
			return {
				ok: true,
				body: `Got it. I won't bring up ${answered.what ?? "this one"} again.${action.verdict === "fine" ? " It now counts as a treat on purpose in your score, up to any limit you've set for it." : ""}`,
			};
		const offered = goalCards([answered.draft], await d.goals(userId));
		if ("line" in offered) return { ok: true, body: `Noted. ${offered.line}` };
		return { ok: true, body: "Noted.", followUps: offered.cards };
	}
	return { ok: false, body: ACT_FAILED };
}

export type ConfirmDeps = {
	messageAt: (userId: string, seq: number) => Promise<ThreadMessage | null>;
	messagesAfter: (userId: string, seq: number) => Promise<ThreadMessage[]>;
	run: (userId: string, card: MoosaProposal) => Promise<Ran>;
	deliver: (userId: string, content: string) => Promise<unknown>;
	refresh: (userId: string) => void;
	now: () => Date;
};

const AFTER_PAGE = 100;

const defaultDeps: ConfirmDeps = {
	messageAt: async (userId, seq) => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		const { messages } = await dotwire.getMessages(inboxRoomId(userId), {
			asUserId: userId,
			beforeSeq: seq + 1,
			limit: 1,
		});
		return messages.find((m) => m.seq === seq) ?? null;
	},
	messagesAfter: async (userId, seq) => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		// #197: every later message, page by page, so a long thread can't hide
		// the result that says this card already ran.
		const all: ThreadMessage[] = [];
		let after = seq;
		for (;;) {
			const { messages } = await dotwire.getMessages(inboxRoomId(userId), {
				asUserId: userId,
				afterSeq: after,
				limit: AFTER_PAGE,
			});
			all.push(...messages);
			const last = Math.max(after, ...messages.map((m) => m.seq));
			if (messages.length < AFTER_PAGE || last === after) return all;
			after = last;
		}
	},
	run: (userId, card) => runAction(userId, card),
	deliver: deliverAsMoosa,
	refresh: refreshLater,
	now: () => new Date(),
};

const running = new Map<string, Promise<MoosaResult | null>>();

export async function confirmAction(
	userId: string,
	seq: number,
	deps: Partial<ConfirmDeps> = {},
): Promise<MoosaResult | null> {
	const key = `${userId}:${seq}`;
	const active = running.get(key);
	if (active) {
		await active.catch(() => {});
		return null;
	}
	const p = confirmOnce(userId, seq, { ...defaultDeps, ...deps });
	running.set(key, p);
	try {
		return await p;
	} finally {
		running.delete(key);
	}
}

async function confirmOnce(
	userId: string,
	seq: number,
	d: ConfirmDeps,
): Promise<MoosaResult | null> {
	const send = async (given: MoosaResult) => {
		const r = moosaResultSchema.safeParse(given).success
			? given
			: { ...given, body: given.ok ? "Done." : ACT_FAILED };
		try {
			await d.deliver(userId, JSON.stringify(r));
		} catch {
			console.warn("[moosa] result undelivered");
		}
		return r;
	};
	const found = await d.messageAt(userId, seq);
	const card =
		found?.senderId === MOOSA_SENDER_ID ? parseMoosaCard(found.content) : null;
	if (!found || card?.type !== "proposal")
		return send({
			type: "result",
			seq,
			ok: false,
			body: CARD_GONE,
			action: null,
		});
	const refuse = (body: string) =>
		send({ type: "result", seq, ok: false, body, action: card.action.type });
	const after = await d.messagesAfter(userId, seq);
	let superseded = false;
	for (const m of after) {
		if (m.senderId !== MOOSA_SENDER_ID) continue;
		const c = parseMoosaCard(m.content);
		if (c?.type === "result" && c.seq === seq && c.ok) return null;
		if (c?.type === "proposal" && c.asked > card.asked) superseded = true;
	}
	if (superseded) return refuse(CARD_SUPERSEDED);
	if (d.now().getTime() - Date.parse(found.time) > MOOSA_PROPOSAL_TTL_MS)
		return refuse(CARD_EXPIRED);
	let ran: Ran;
	try {
		ran = await d.run(userId, card);
	} catch {
		ran = { ok: false, body: ACT_FAILED };
	}
	const result = await send({
		type: "result",
		seq,
		ok: ran.ok,
		body: ran.body,
		action: card.action.type,
	});
	for (const next of ran.followUps ?? [])
		try {
			const proposal = { type: "proposal", asked: card.asked, ...next };
			if (!moosaProposalSchema.safeParse(proposal).success) continue;
			await d.deliver(userId, JSON.stringify(proposal));
		} catch {
			console.warn("[moosa] result undelivered");
		}
	if (ran.ok) d.refresh(userId);
	return result;
}

export function confirmLater(userId: string, seq: number): void {
	void confirmAction(userId, seq).catch((e) => {
		console.warn("[moosa] confirm failed", e);
	});
}

export function inboxRoute(
	content: string,
): { to: "confirm"; seq: number } | { to: "ask" } {
	const card = parseMoosaCard(content);
	return card?.type === "confirm"
		? { to: "confirm", seq: card.seq }
		: { to: "ask" };
}
