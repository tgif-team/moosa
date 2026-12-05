import {
	inboxRefreshSchema,
	type MoosaAnswerReason,
	moosaAnswerSchema,
	moosaMessageSchema,
} from "@moosa/shared";

export type InboxMessage = {
	seq: number;
	senderId: string;
	content: string;
	time?: string;
};
export type ThreadItem = {
	key: string;
	seq: number;
	from: "moosa" | "me";
	kind: "answer" | "message";
	body: string;
	reason?: MoosaAnswerReason;
	suggestions?: string[];
	time?: string;
};
export type ThreadAction = {
	kind: "settings" | "today" | "retry" | "goals";
	label: string;
};

export const SUGGESTIONS = [
	"Why was yesterday red?",
	"How much room do I have for delivery this week?",
	"How did this week go?",
] as const;

export const SEPARATOR_GAP_MS = 15 * 60_000;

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
	if (reason === "goal") return { kind: "goals", label: "Open goal chat" };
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
		if (item)
			items.push(m.time === undefined ? item : { ...item, time: m.time });
	}
	return items;
}

export function separatorKeys(
	items: { key: string; time?: string }[],
): Set<string> {
	const keys = new Set<string>();
	let prev: number | null = null;
	for (const i of items) {
		const at = i.time === undefined ? Number.NaN : Date.parse(i.time);
		if (Number.isNaN(at)) continue;
		if (prev === null || at - prev >= SEPARATOR_GAP_MS) keys.add(i.key);
		prev = at;
	}
	return keys;
}

export function separatorLabel(time: string, now: Date): string {
	const d = new Date(time);
	const clock = d.toLocaleTimeString(undefined, {
		hour: "2-digit",
		minute: "2-digit",
	});
	const days = Math.round(
		(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
			new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
			86_400_000,
	);
	if (days <= 0) return clock;
	if (days === 1) return `Yesterday ${clock}`;
	const date = d.toLocaleDateString(undefined, {
		month: "short",
		day: "numeric",
		...(d.getFullYear() !== now.getFullYear() && { year: "numeric" }),
	});
	return `${date}, ${clock}`;
}

export function hintItem(items: ThreadItem[]): ThreadItem | null {
	for (let n = items.length - 1; n >= 0; n--) {
		const i = items[n];
		if (i === undefined || i.from === "me") return null;
		if (i.kind === "answer")
			return i.suggestions?.length || actionFor(i.reason) ? i : null;
	}
	return null;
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

export function clearedLine(result: {
	cleared: number;
	failed: number;
}): string | null {
	if (result.failed === 0) return null;
	return `Cleared ${result.cleared}. ${result.failed} could not be removed.`;
}
