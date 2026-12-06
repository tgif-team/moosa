import {
	MOOSA_PROPOSAL_TTL_MS,
	MOOSA_SENDER_ID,
	type MoosaCard,
	type MoosaProposal,
	type MoosaResult,
	moosaProposalSchema,
	moosaResultSchema,
	parseMoosaCard,
} from "@moosa/shared";
import {
	ACT_FAILED,
	type ActionDeps,
	type Applied,
	applyAction,
} from "./actions";
import type { ThreadMessage } from "./ask";
import { deliverAsMoosa } from "./deliver";
import { refreshLater } from "./refresh";

export {
	ACT_FAILED,
	type ActionDeps as RunDeps,
	GOAL_GONE,
	GOALS_FULL,
	PATTERN_GONE,
	PURCHASE_GONE,
} from "./actions";

export const CARD_GONE = "I can't find that card any more.";
export const CARD_SUPERSEDED =
	"That card is from an earlier question. Ask me again.";
export const CARD_EXPIRED = "That card has expired. Ask me again.";

export type Ran = { ok: boolean; body: string; followUps?: MoosaCard[] };

export async function runAction(
	userId: string,
	card: MoosaProposal,
	deps: Partial<ActionDeps> = {},
): Promise<Applied> {
	return applyAction(
		userId,
		card.action,
		{ title: card.title, detail: card.detail },
		deps,
	);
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
