import { MOOSA_SENDER_ID, parseUserMessage } from "@moosa/shared";
import { askOrNull } from "../llm-seam";
import type { ThreadMessage } from "../moosa/ask";
import { languageOf } from "../moosa/period";
import { aiUsesPurchaseDetails } from "../settings";
import {
	moosaText,
	previewOf,
	questionsIn,
	type RoomReader,
	roomAskDeps,
	roomConfirmDeps,
} from "./room";
import {
	type ConversationRow,
	conversationOf,
	noteAnswer,
	noteQuestion,
	setTitle,
} from "./store";
import {
	cleanTitle,
	fallbackTitle,
	RETITLE_TASK,
	retitleSchema,
	TITLE_TASK,
	titleSchema,
} from "./title";

// What happens when a message lands in a conversation room (#263): a
// question goes to the Ask Moosa pipeline scoped to this room, a card tap to
// the confirm step, and Moosa's reply updates the list row and its title.

export type PostSendCtx = {
	roomId: string;
	seq: number;
	content: string;
	senderUserId: string;
};

/** From the third question on, the title may be rewritten once. */
export const RETITLE_FROM = 3;
const TITLE_MODEL = "mistral-small-latest";
const TITLE_BUDGET_MS = 8_000;

export type ConversationDeps = {
	find: (roomId: string) => Promise<ConversationRow | null>;
	ask: (
		userId: string,
		content: string,
		deps: ReturnType<typeof roomAskDeps>,
		seq: number,
	) => Promise<unknown>;
	confirm: (
		userId: string,
		seq: number,
		deps: ReturnType<typeof roomConfirmDeps>,
		goal?: unknown,
	) => Promise<unknown>;
	/** A tap that acts without a card (#262's "do"), scoped to this room. */
	act: (
		userId: string,
		action: import("@moosa/shared").MoosaAction,
		seq: number,
		deps: ReturnType<typeof roomConfirmDeps>,
	) => Promise<unknown>;
	/** Undo on one of Moosa's results, scoped to this room. */
	undo: (
		userId: string,
		target: number,
		seq: number,
		deps: ReturnType<typeof roomConfirmDeps>,
	) => Promise<unknown>;
	noteQuestion: typeof noteQuestion;
	noteAnswer: typeof noteAnswer;
	setTitle: typeof setTitle;
	aiOn: (userId: string) => Promise<boolean>;
	model: <T>(
		task: string,
		input: Record<string, unknown>,
		schema: import("zod").ZodType<T>,
	) => Promise<T | null>;
	room?: () => Promise<RoomReader>;
	now: () => Date;
};

const defaults: ConversationDeps = {
	find: conversationOf,
	ask: async (userId, content, deps, seq) => {
		const { askMoosa } = await import("../moosa/ask");
		return askMoosa(userId, content, deps, new Date(), seq);
	},
	confirm: async (userId, seq, deps, goal) => {
		const { confirmAction } = await import("../moosa/confirm");
		return confirmAction(userId, seq, deps, goal);
	},
	act: async (userId, action, seq, deps) => {
		const { doAction } = await import("../moosa/confirm");
		return doAction(userId, action, seq, deps);
	},
	undo: async (userId, target, seq, deps) => {
		const { undoAction } = await import("../moosa/confirm");
		return undoAction(userId, target, seq, deps);
	},
	noteQuestion,
	noteAnswer,
	setTitle,
	aiOn: aiUsesPurchaseDetails,
	model: (task, input, schema) =>
		askOrNull({
			task,
			input,
			schema,
			model: TITLE_MODEL,
			budgetMs: TITLE_BUDGET_MS,
			temperature: 0.3,
		}),
	now: () => new Date(),
};

/** True when the room is a conversation (handled here); false otherwise. */
export async function conversationPostSend(
	ctx: PostSendCtx,
	over: Partial<ConversationDeps> = {},
): Promise<boolean> {
	const d: ConversationDeps = { ...defaults, ...over };
	const conv = await d.find(ctx.roomId);
	if (!conv) return false;
	const askDeps = roomAskDeps(conv.id, d.room);
	if (ctx.senderUserId === conv.userId) {
		const { inboxRoute } = await import("../moosa/confirm");
		const r = inboxRoute(ctx.content);
		if (r.to === "confirm") {
			later(
				d.confirm(conv.userId, r.seq, roomConfirmDeps(conv.id, d.room), r.goal),
			);
			return true;
		}
		if (r.to === "do") {
			later(
				d.act(conv.userId, r.action, ctx.seq, roomConfirmDeps(conv.id, d.room)),
			);
			return true;
		}
		if (r.to === "undo") {
			later(
				d.undo(conv.userId, r.seq, ctx.seq, roomConfirmDeps(conv.id, d.room)),
			);
			return true;
		}
		const { viewing } = parseUserMessage(ctx.content);
		await d.noteQuestion(conv.id, d.now(), viewing, conv.questions + 1);
		later(d.ask(conv.userId, ctx.content, askDeps, ctx.seq));
		return true;
	}
	if (ctx.senderUserId !== MOOSA_SENDER_ID) return true;
	const said = moosaText(ctx.content);
	await d.noteAnswer(conv.id, d.now(), said ? previewOf(said) : null);
	if (said)
		later(
			(async () =>
				retitle(conv, said, ctx.seq, await askDeps.thread(conv.userId), d))(),
		);
	return true;
}

// The webhook answers at once; the answer and the title follow in their own time.
const pending = new Set<Promise<unknown>>();
function later(p: Promise<unknown>): void {
	const run = p.catch((e) =>
		console.warn(
			"[conversations] failed",
			e instanceof Error ? e.name : "error",
		),
	);
	pending.add(run);
	void run.finally(() => pending.delete(run));
}

/** For tests: waits for everything started by conversationPostSend. */
export async function settled(): Promise<void> {
	while (pending.size) await Promise.all([...pending]);
}

/** Writes the title after the first answer, and rewrites it once on a shift. */
export async function retitle(
	conv: ConversationRow,
	answer: string,
	seq: number,
	thread: ThreadMessage[],
	d: Pick<ConversationDeps, "aiOn" | "model" | "setTitle">,
): Promise<void> {
	const asked = questionsIn(thread, conv.userId).filter((q) => q.seq < seq);
	const first = asked[0];
	const latest = asked.at(-1);
	if (!first || !latest) return;
	const language = languageOf(latest.text);
	if (conv.title === null) {
		const on = await d.aiOn(conv.userId);
		const out = on
			? await d.model(
					TITLE_TASK,
					{ question: first.text, answer, language },
					titleSchema,
				)
			: null;
		await d.setTitle(
			conv.id,
			(out && cleanTitle(out.title)) ?? fallbackTitle(first.text),
			false,
		);
		return;
	}
	if (conv.retitled || asked.length < RETITLE_FROM) return;
	if (!(await d.aiOn(conv.userId))) return;
	const out = await d.model(
		RETITLE_TASK,
		{ title: conv.title, question: latest.text, answer, language },
		retitleSchema,
	);
	const next = out?.shifted ? cleanTitle(out.title) : null;
	if (next && next !== conv.title) await d.setTitle(conv.id, next, true);
}
