import {
	type CreateGoal,
	createGoalSchema,
	isGoalAction,
	MOOSA_PROPOSAL_TTL_MS,
	MOOSA_SENDER_ID,
	type MoosaAction,
	type MoosaActionType,
	type MoosaCard,
	type MoosaProposal,
	type MoosaResult,
	moosaActionSchema,
	moosaProposalSchema,
	moosaResultSchema,
	parseMoosaCard,
} from "@moosa/shared";
import { todayIn } from "../review/dates";
import {
	ACT_FAILED,
	type ActionDeps,
	type Applied,
	applyAction,
	stampOf,
	stateOf,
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
export const EDIT_INVALID =
	"That goal is missing a detail or has one that doesn't fit. Edit it and try again.";
export const UNDO_GONE = "I can't find that change any more.";
export const UNDO_DONE = "That one is already undone.";
export const UNDO_EXPIRED = "That change is too old to undo.";
export const UNDO_CHANGED =
	"That changed again since. Tell me what it should be now.";

const TEXT_MAX = 80;
const WORDS_MAX = 1000;

/**
 * The goal the user edited on a goal_add or goal_update card, checked like a
 * goal the app saves itself: the shared schema, the same goal type and
 * currency as the draft, real text, an amount above zero and, for saving, a
 * date after today. Empty words fall back to the draft's words. Null when the
 * edit can't be saved.
 */
export function editedGoal(
	draft: CreateGoal,
	raw: unknown,
	today: string,
): CreateGoal | null {
	if (typeof raw !== "object" || raw === null) return null;
	const given = raw as Record<string, unknown>;
	const words =
		typeof given.originalWords === "string" ? given.originalWords.trim() : "";
	const parsed = createGoalSchema.safeParse({
		...given,
		originalWords: words || draft.originalWords,
	});
	if (!parsed.success) return null;
	const g = parsed.data;
	if (g.type !== draft.type || g.originalWords.length > WORDS_MAX) return null;
	const text = (t: string) => {
		const v = t.trim();
		return v.length > 0 && v.length <= TEXT_MAX ? v : null;
	};
	const above = (amount: string) => Number(amount) > 0;
	if (g.type === "limit" && draft.type === "limit") {
		const subject = text(g.subject);
		if (!subject || !above(g.cap.amount)) return null;
		if (g.cap.currency !== draft.cap.currency) return null;
		return { ...g, subject };
	}
	if (g.type === "swap") {
		const situation = text(g.situation);
		const avoid = text(g.avoid);
		const prefer = text(g.prefer);
		if (!situation || !avoid || !prefer) return null;
		return { ...g, situation, avoid, prefer };
	}
	if (g.type === "save_toward" && draft.type === "save_toward") {
		if (!above(g.target.amount) || g.by <= today) return null;
		if (g.target.currency !== draft.target.currency) return null;
		return g;
	}
	return null;
}

/**
 * The card as the user confirmed it: on a goal card with an edited goal, the
 * edit takes the draft's place. A goal on any other card is ignored.
 */
export function withEdit(
	card: MoosaProposal,
	raw: unknown,
	today: string,
): MoosaProposal | null {
	const action = card.action;
	if (raw === undefined) return card;
	if (action.type !== "goal_add" && action.type !== "goal_update") return card;
	const goal = editedGoal(action.goal, raw, today);
	return goal ? { ...card, action: { ...action, goal } } : null;
}

export type Ran = {
	ok: boolean;
	body: string;
	undo?: MoosaAction | null;
	followUps?: MoosaCard[];
};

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
	apply: typeof applyAction;
	state: typeof stateOf;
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
	apply: applyAction,
	state: stateOf,
	deliver: deliverAsMoosa,
	refresh: refreshLater,
	now: () => new Date(),
};

const running = new Map<string, Promise<MoosaResult | null>>();

async function once(
	key: string,
	start: () => Promise<MoosaResult | null>,
): Promise<MoosaResult | null> {
	const active = running.get(key);
	if (active) {
		await active.catch(() => {});
		return null;
	}
	const p = start();
	running.set(key, p);
	try {
		return await p;
	} finally {
		running.delete(key);
	}
}

async function send(
	userId: string,
	d: ConfirmDeps,
	given: MoosaResult,
): Promise<MoosaResult> {
	const r = moosaResultSchema.safeParse(given).success
		? given
		: { ...given, body: given.ok ? "Done." : ACT_FAILED };
	try {
		await d.deliver(userId, JSON.stringify(r));
	} catch {
		console.warn("[moosa] result undelivered");
	}
	return r;
}

async function attempt(run: () => Promise<Ran>): Promise<Ran> {
	try {
		return await run();
	} catch {
		return { ok: false, body: ACT_FAILED };
	}
}

async function undoable(
	userId: string,
	d: ConfirmDeps,
	undo: MoosaAction | null | undefined,
): Promise<{ undo: MoosaAction | null; stamp?: string }> {
	if (!undo || !moosaActionSchema.safeParse(undo).success)
		return { undo: null };
	try {
		return { undo, stamp: stampOf(await d.state(userId, undo)) };
	} catch {
		return { undo: null };
	}
}

async function finish(
	userId: string,
	d: ConfirmDeps,
	head: { seq: number; action: MoosaActionType; asked: number; undid?: number },
	ran: Ran,
): Promise<MoosaResult> {
	const { asked, undid, ...rest } = head;
	const result = await send(userId, d, {
		type: "result",
		...rest,
		ok: ran.ok,
		body: ran.body,
		...(ran.ok && {
			...(undid !== undefined && { undid }),
			...(await undoable(userId, d, ran.undo)),
		}),
	});
	for (const next of ran.followUps ?? [])
		try {
			const proposal = { type: "proposal", asked, ...next };
			if (!moosaProposalSchema.safeParse(proposal).success) continue;
			await d.deliver(userId, JSON.stringify(proposal));
		} catch {
			console.warn("[moosa] result undelivered");
		}
	if (ran.ok) d.refresh(userId);
	return result;
}

async function answered(
	userId: string,
	d: ConfirmDeps,
	seq: number,
): Promise<boolean> {
	for (const m of await d.messagesAfter(userId, seq)) {
		if (m.senderId !== MOOSA_SENDER_ID) continue;
		const c = parseMoosaCard(m.content);
		if (c?.type === "result" && c.seq === seq) return true;
	}
	return false;
}

/** `goal` is the edited goal from the confirm message, if the user sent one. */
export async function confirmAction(
	userId: string,
	seq: number,
	deps: Partial<ConfirmDeps> = {},
	goal?: unknown,
): Promise<MoosaResult | null> {
	return once(`${userId}:${seq}`, () =>
		confirmOnce(userId, seq, { ...defaultDeps, ...deps }, goal),
	);
}

async function confirmOnce(
	userId: string,
	seq: number,
	d: ConfirmDeps,
	goal: unknown,
): Promise<MoosaResult | null> {
	const found = await d.messageAt(userId, seq);
	const card =
		found?.senderId === MOOSA_SENDER_ID ? parseMoosaCard(found.content) : null;
	if (!found || card?.type !== "proposal")
		return send(userId, d, {
			type: "result",
			seq,
			ok: false,
			body: CARD_GONE,
			action: null,
		});
	const refuse = (body: string) =>
		send(userId, d, {
			type: "result",
			seq,
			ok: false,
			body,
			action: card.action.type,
		});
	const after = await d.messagesAfter(userId, seq);
	let superseded = false;
	for (const m of after) {
		if (m.senderId !== MOOSA_SENDER_ID) continue;
		const c = parseMoosaCard(m.content);
		if (c?.type === "result" && c.seq === seq && c.ok) return null;
		if (
			c?.type === "proposal" &&
			c.asked > card.asked &&
			card.undoes === undefined &&
			isGoalAction(c.action.type) &&
			isGoalAction(card.action.type)
		)
			superseded = true;
	}
	if (superseded) return refuse(CARD_SUPERSEDED);
	if (d.now().getTime() - Date.parse(found.time) > MOOSA_PROPOSAL_TTL_MS)
		return refuse(CARD_EXPIRED);
	const { undoes } = card;
	if (undoes !== undefined)
		return once(`${userId}:undo:${undoes}`, () =>
			undoOnce(userId, undoes, seq, d),
		);
	const confirmed = withEdit(card, goal, todayIn(d.now()));
	if (!confirmed) return refuse(EDIT_INVALID);
	const ran = await attempt(() => d.run(userId, confirmed));
	return finish(
		userId,
		d,
		{ seq, action: card.action.type, asked: card.asked },
		ran,
	);
}

export async function doAction(
	userId: string,
	action: MoosaAction,
	seq: number,
	deps: Partial<ConfirmDeps> = {},
): Promise<MoosaResult | null> {
	const d = { ...defaultDeps, ...deps };
	return once(`${userId}:do:${seq}`, async () => {
		if (await answered(userId, d, seq)) return null;
		const ran = await attempt(() => d.apply(userId, action, null));
		return finish(userId, d, { seq, action: action.type, asked: seq }, ran);
	});
}

export async function undoAction(
	userId: string,
	targetSeq: number,
	seq: number,
	deps: Partial<ConfirmDeps> = {},
): Promise<MoosaResult | null> {
	const d = { ...defaultDeps, ...deps };
	return once(`${userId}:undo:${targetSeq}`, async () =>
		(await answered(userId, d, seq))
			? null
			: undoOnce(userId, targetSeq, seq, d),
	);
}

async function undoOnce(
	userId: string,
	targetSeq: number,
	seq: number,
	d: ConfirmDeps,
): Promise<MoosaResult | null> {
	const found = await d.messageAt(userId, targetSeq);
	const target =
		found?.senderId === MOOSA_SENDER_ID ? parseMoosaCard(found.content) : null;
	if (!found || target?.type !== "result" || !target.ok || !target.undo)
		return send(userId, d, {
			type: "result",
			seq,
			ok: false,
			body: UNDO_GONE,
			action: null,
		});
	const undo = target.undo;
	const refuse = (body: string) =>
		send(userId, d, {
			type: "result",
			seq,
			ok: false,
			body,
			action: undo.type,
		});
	if (d.now().getTime() - Date.parse(found.time) > MOOSA_PROPOSAL_TTL_MS)
		return refuse(UNDO_EXPIRED);
	for (const m of await d.messagesAfter(userId, targetSeq)) {
		if (m.senderId !== MOOSA_SENDER_ID) continue;
		const c = parseMoosaCard(m.content);
		if (c?.type === "result" && c.ok && c.undid === targetSeq)
			return refuse(UNDO_DONE);
	}
	const ran = await attempt(async () =>
		stampOf(await d.state(userId, undo)) === target.stamp
			? d.apply(userId, undo, null)
			: { ok: false, body: UNDO_CHANGED },
	);
	return finish(
		userId,
		d,
		{ seq, action: undo.type, asked: seq, undid: targetSeq },
		ran,
	);
}

export function confirmLater(
	userId: string,
	seq: number,
	goal?: unknown,
): void {
	void confirmAction(userId, seq, {}, goal).catch((e) => {
		console.warn("[moosa] confirm failed", e);
	});
}

export function doLater(
	userId: string,
	action: MoosaAction,
	seq: number,
): void {
	void doAction(userId, action, seq).catch((e) => {
		console.warn("[moosa] do failed", e);
	});
}

export function undoLater(
	userId: string,
	targetSeq: number,
	seq: number,
): void {
	void undoAction(userId, targetSeq, seq).catch((e) => {
		console.warn("[moosa] undo failed", e);
	});
}

export function inboxRoute(
	content: string,
):
	| { to: "confirm"; seq: number; goal?: unknown }
	| { to: "do"; action: MoosaAction }
	| { to: "undo"; seq: number }
	| { to: "ask" } {
	const card = parseMoosaCard(content);
	if (card?.type === "do") return { to: "do", action: card.action };
	if (card?.type === "undo") return { to: "undo", seq: card.seq };
	if (card?.type !== "confirm") return { to: "ask" };
	return card.goal === undefined
		? { to: "confirm", seq: card.seq }
		: { to: "confirm", seq: card.seq, goal: card.goal };
}
