import {
	inboxRefreshSchema,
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
};

export const SUGGESTIONS = [
	"Why was yesterday red?",
	"How much room do I have for delivery this week?",
	"How did this week go?",
] as const;

function moosaBody(content: string): Pick<ThreadItem, "kind" | "body"> | null {
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return null;
	}
	const answer = moosaAnswerSchema.safeParse(json);
	if (answer.success) return { kind: "answer", body: answer.data.body };
	const message = moosaMessageSchema.safeParse(json);
	return message.success ? { kind: "message", body: message.data.body } : null;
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
