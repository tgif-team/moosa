import {
	MOOSA_SENDER_ID,
	moosaAnswerSchema,
	parseMoosaCard,
	parseUserMessage,
} from "@moosa/shared";
import type { AskDeps, ThreadMessage } from "../moosa/ask";
import type { ConfirmDeps } from "../moosa/confirm";

// Scopes the Ask Moosa pipeline (#262, Márk's) to one conversation room
// (#263). The pipeline reads "the thread" and sends its answer through deps;
// here both point at this room only, so the model never sees another
// conversation. Nothing in the pipeline itself changes.

export type RoomReader = {
	getMessages: (
		roomId: string,
		o: {
			asUserId: string;
			limit?: number;
			beforeSeq?: number;
			afterSeq?: number;
		},
	) => Promise<{ messages: ThreadMessage[] }>;
	sendAsUser: (
		roomId: string,
		userId: string,
		content: string,
	) => Promise<{ seq: number }>;
};

const live = async (): Promise<RoomReader> =>
	(await import("../../dotwire")).dotwire as unknown as RoomReader;

const HISTORY = 50;
const AFTER_PAGE = 100;

export function roomAskDeps(
	roomId: string,
	client: () => Promise<RoomReader> = live,
): Pick<AskDeps, "thread" | "deliver"> {
	return {
		thread: async (userId) => {
			try {
				const c = await client();
				return (
					await c.getMessages(roomId, { asUserId: userId, limit: HISTORY })
				).messages;
			} catch {
				return [];
			}
		},
		deliver: async (_userId, content) =>
			(await client()).sendAsUser(roomId, MOOSA_SENDER_ID, content),
	};
}

export function roomConfirmDeps(
	roomId: string,
	client: () => Promise<RoomReader> = live,
): Pick<ConfirmDeps, "messageAt" | "messagesAfter" | "deliver"> {
	return {
		messageAt: async (userId, seq) => {
			const { messages } = await (await client()).getMessages(roomId, {
				asUserId: userId,
				beforeSeq: seq + 1,
				limit: 1,
			});
			return messages.find((m) => m.seq === seq) ?? null;
		},
		messagesAfter: async (userId, seq) => {
			const c = await client();
			const all: ThreadMessage[] = [];
			let after = seq;
			for (;;) {
				const { messages } = await c.getMessages(roomId, {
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
		deliver: async (_userId, content) =>
			(await client()).sendAsUser(roomId, MOOSA_SENDER_ID, content),
	};
}

const PREVIEW_MAX = 140;

/** What Moosa said in a message, as plain text; null for anything else. */
export function moosaText(content: string): string | null {
	const card = parseMoosaCard(content);
	if (card?.type === "proposal") return card.body || card.title;
	if (card?.type === "result") return card.body;
	try {
		const a = moosaAnswerSchema.safeParse(JSON.parse(content));
		return a.success ? a.data.body : null;
	} catch {
		return null;
	}
}

export function previewOf(text: string): string {
	const t = text.replace(/\s+/g, " ").trim();
	return t.length > PREVIEW_MAX
		? `${t.slice(0, PREVIEW_MAX - 1).trimEnd()}…`
		: t;
}

/** The user's questions in a room, oldest first (confirm taps left out). */
export function questionsIn(
	messages: ThreadMessage[],
	userId: string,
): { seq: number; text: string }[] {
	return [...messages]
		.filter((m) => m.senderId === userId && parseMoosaCard(m.content) === null)
		.sort((a, b) => a.seq - b.seq)
		.map((m) => ({ seq: m.seq, text: parseUserMessage(m.content).text.trim() }))
		.filter((q) => q.text.length > 0);
}
