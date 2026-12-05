import {
	inboxRefreshSchema,
	type MoosaAnswerReason,
	moosaAnswerSchema,
	moosaMessageSchema,
} from "@moosa/shared";

export type InboxMessage = { seq: number; senderId: string; content: string };
export type ThreadItem = {
	key: string;
	seq: number;
	from: "moosa" | "me";
	kind: "answer" | "message";
	body: string;
	reason?: MoosaAnswerReason;
	suggestions?: string[];
};
export type ThreadAction = {
	kind: "settings" | "today" | "retry";
	label: string;
};

export const SUGGESTIONS = [
	"Why was yesterday red?",
	"How much room do I have for delivery this week?",
	"How did this week go?",
] as const;

function moosaBody(
	content: string,
): Pick<ThreadItem, "kind" | "body" | "reason" | "suggestions"> | null {
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return null;
	}
	const answer = moosaAnswerSchema.safeParse(json);
	if (answer.success) {
		const { body, reason, suggestions } = answer.data;
		return {
			kind: "answer",
			body,
			...(reason && { reason }),
			...(suggestions && { suggestions }),
		};
	}
	const message = moosaMessageSchema.safeParse(json);
	return message.success ? { kind: "message", body: message.data.body } : null;
}

export function actionFor(
	reason: MoosaAnswerReason | undefined,
): ThreadAction | null {
	if (reason === "ai_off") return { kind: "settings", label: "Open Settings" };
	if (reason === "today_pending") return { kind: "today", label: "Open Today" };
	if (reason === "unavailable") return { kind: "retry", label: "Try again" };
	return null;
}

export function questionBefore(
	items: ThreadItem[],
	seq: number,
): string | null {
	let best: ThreadItem | undefined;
	for (const i of items) {
		if (i.from === "me" && i.seq < seq && (!best || i.seq > best.seq)) best = i;
	}
	return best?.body ?? null;
}

export function threadItems(
	messages: InboxMessage[],
	userId: string | undefined,
): ThreadItem[] {
	const seen = new Set<number>();
	const items: ThreadItem[] = [];
	for (const m of [...messages].sort((a, b) => a.seq - b.seq)) {
		if (seen.has(m.seq)) continue;
		seen.add(m.seq);
		let item: ThreadItem | null = null;
		if (m.senderId === "moosa") {
			const line = moosaBody(m.content);
			if (line !== null)
				item = { key: String(m.seq), seq: m.seq, from: "moosa", ...line };
		} else if (userId !== undefined && m.senderId === userId) {
			item = {
				key: String(m.seq),
				seq: m.seq,
				from: "me",
				kind: "message",
				body: m.content,
			};
		}
		if (item) items.push(item);
	}
	return items;
}

export function awaitingAnswer(
	items: ThreadItem[],
	ackSeq: number | null,
): boolean {
	if (ackSeq === null) return false;
	return !items.some(
		(i) => i.from === "moosa" && i.kind === "answer" && i.seq > ackSeq,
	);
}

export function latestRefreshSeq(messages: InboxMessage[]): number | null {
	let best: number | null = null;
	for (const m of messages) {
		if (m.senderId !== "system") continue;
		let json: unknown;
		try {
			json = JSON.parse(m.content);
		} catch {
			continue;
		}
		if (
			inboxRefreshSchema.safeParse(json).success &&
			(best === null || m.seq > best)
		)
			best = m.seq;
	}
	return best;
}
