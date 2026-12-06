import {
	inboxRefreshSchema,
	isGoalAction,
	MOOSA_PROPOSAL_TTL_MS,
	MOOSA_SENDER_ID,
	type MoosaActionType,
	type MoosaAnswerReason,
	type MoosaResult,
	moosaAnswerSchema,
	moosaMessageSchema,
	parseMoosaCard,
	parseUserMessage,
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
	kind: "answer" | "message" | "proposal";
	body: string;
	/** #236: the label of what the user had open when asking. */
	viewing?: string;
	reason?: MoosaAnswerReason;
	suggestions?: string[];
	open?: "questions";
	time?: string;
	undo?: "can" | "done";
	card?: {
		title: string;
		detail: string | null;
		confirm: string;
		action: MoosaActionType;
		asked: number;
		state: CardState;
		results: number;
	};
};
export type CardState = "open" | "done" | "failed" | "closed";
export type ThreadAction = {
	kind: "settings" | "today" | "retry";
	label: string;
};

export const SUGGESTIONS_MAX = 3;

export type EmptySuggestionState = {
	/** Yesterday has a score to ask about (it is not still learning). */
	yesterdayScored: boolean;
	/** Words of a limit goal the user has, e.g. "food delivery"; null without one. */
	limitSubject: string | null;
	/** A purchase from today or yesterday; `day` reads as "today"/"yesterday". */
	latestPurchase: { name: string; day: string } | null;
};

/**
 * The chips on an empty thread, built from what is true for this user, at
 * most three: yesterday, room, week, then a recent purchase.
 */
export function emptySuggestions(s: EmptySuggestionState): string[] {
	const chips: string[] = [];
	if (s.yesterdayScored) chips.push("Why did yesterday score the way it did?");
	if (s.limitSubject)
		chips.push(`How much room do I have left for ${s.limitSubject}?`);
	chips.push("How did this week go?");
	if (s.latestPurchase)
		chips.push(`${s.latestPurchase.name} ${s.latestPurchase.day} was planned`);
	return chips.slice(0, SUGGESTIONS_MAX);
}

/** How long after a confirm the touched screens are fetched again, in ms. */
export const CONFIRM_REFRESH_MS = [3_000, 10_000] as const;

export type RefreshKey =
	| "goals"
	| "review"
	| "transactions"
	| "patterns"
	| "money"
	| "knows"
	| "checkin"
	| "days"
	| "trips"
	| "commitments";

/**
 * Refreshes what a confirmed card changes even if the user has left Ask
 * Moosa: the query client outlives the screen. Returns a cancel function.
 */
export function scheduleRefresh(
	action: MoosaActionType,
	invalidate: (key: RefreshKey) => void,
	delays: readonly number[] = CONFIRM_REFRESH_MS,
	timer: (fn: () => void, ms: number) => unknown = setTimeout,
): void {
	for (const ms of delays)
		timer(() => {
			for (const k of touchedBy(action)) invalidate(k);
		}, ms);
}

export const SEPARATOR_GAP_MS = 15 * 60_000;

function moosaBody(
	content: string,
): Pick<
	ThreadItem,
	"kind" | "body" | "reason" | "suggestions" | "open"
> | null {
	if (parseMoosaCard(content)) return null;
	let json: unknown;
	try {
		json = JSON.parse(content);
	} catch {
		return null;
	}
	const answer = moosaAnswerSchema.safeParse(json);
	if (answer.success) {
		const { body, reason, suggestions, open } = answer.data;
		return {
			kind: "answer",
			body,
			...(reason && { reason }),
			...(suggestions && { suggestions }),
			...(open && { open }),
		};
	}
	if ((json as { kind?: unknown } | null)?.kind === "noticed") return null;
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

/**
 * The idempotency key of a tap on a card: a new one after each result, and a
 * different one when the user edited the goal, so an edited confirm after a
 * failed plain one is never deduped.
 */
export function confirmKey(
	seq: number,
	results: number,
	goal?: unknown,
): string {
	const key = `confirm:${seq}:${results}`;
	return goal === undefined || goal === null ? key : `${key}:${goalHash(goal)}`;
}

export function undoKey(
	messages: InboxMessage[],
	userId: string | undefined,
	seq: number,
): string {
	const sent = messages.filter((m) => {
		if (m.senderId !== userId) return false;
		const card = parseMoosaCard(m.content);
		return card?.type === "undo" && card.seq === seq;
	}).length;
	return `undo:${seq}:${sent}`;
}

export function doKey(type: MoosaActionType, at: number): string {
	return `do:${type}:${at}`;
}

export function resultFor(
	messages: InboxMessage[],
	seq: number,
): MoosaResult | null {
	for (const m of messages) {
		if (m.senderId !== MOOSA_SENDER_ID) continue;
		const card = parseMoosaCard(m.content);
		if (card?.type === "result" && card.seq === seq) return card;
	}
	return null;
}

/** A short hash of a value that ignores key order (FNV-1a, base 36). */
export function goalHash(value: unknown): string {
	const text = stable(value);
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(36);
}

function stable(value: unknown): string {
	if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
	if (value && typeof value === "object")
		return `{${Object.keys(value)
			.sort()
			.map(
				(k) =>
					`${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`,
			)
			.join(",")}}`;
	return JSON.stringify(value) ?? "null";
}

const PAYMENT_KEYS: RefreshKey[] = ["transactions", "review", "money", "knows"];
const TOUCHED: Record<MoosaActionType, RefreshKey[]> = {
	purchase_context: ["review", "transactions"],
	goal_add: ["goals", "review"],
	goal_update: ["goals", "review"],
	goal_remove: ["goals", "review"],
	pattern_answer: ["patterns", "review"],
	payment_set: PAYMENT_KEYS,
	rule_set: PAYMENT_KEYS,
	split: PAYMENT_KEYS,
	split_remove: PAYMENT_KEYS,
	purchase_add: PAYMENT_KEYS,
	purchase_remove: PAYMENT_KEYS,
	group_set: ["money", "knows"],
	checkin_set: ["checkin", "review"],
	budget_set: ["money", "knows"],
	event_add: ["days", "review"],
	event_remove: ["days", "review"],
	step_said: ["commitments", "review"],
	balance_set: ["money"],
	trip_add: ["trips", "days"],
	trip_remove: ["trips", "days", "goals"],
	trip_bucket: ["trips", "goals", "money"],
	trip_line: ["trips", "goals"],
	trip_match: ["trips", "money"],
};

export function touchedBy(action: MoosaActionType | null): RefreshKey[] {
	return action === null ? [] : TOUCHED[action];
}

export function threadItems(
	messages: InboxMessage[],
	userId: string | undefined,
	now: Date = new Date(),
): ThreadItem[] {
	const seen = new Set<number>();
	const items: ThreadItem[] = [];
	const outcomes = new Map<number, { ok: boolean; count: number }>();
	const undoable = new Map<number, boolean>();
	const undone = new Set<number>();
	const age = (time: string | undefined) => {
		const at = time === undefined ? Number.NaN : Date.parse(time);
		return Number.isNaN(at) ? 0 : now.getTime() - at;
	};
	for (const m of [...messages].sort((a, b) => a.seq - b.seq)) {
		if (seen.has(m.seq)) continue;
		seen.add(m.seq);
		let item: ThreadItem | null = null;
		if (m.senderId === "moosa") {
			const card = parseMoosaCard(m.content);
			if (card?.type === "proposal") {
				item = {
					key: String(m.seq),
					seq: m.seq,
					from: "moosa",
					kind: "proposal",
					body: card.body,
					card: {
						title: card.title,
						detail: card.detail,
						confirm: card.confirm,
						action: card.action.type,
						asked: card.asked,
						state: "open",
						results: 0,
					},
				};
			} else if (card?.type === "result") {
				const prev = outcomes.get(card.seq);
				outcomes.set(card.seq, {
					ok: card.ok || prev?.ok === true,
					count: (prev?.count ?? 0) + 1,
				});
				if (card.ok && card.undo)
					undoable.set(m.seq, age(m.time) <= MOOSA_PROPOSAL_TTL_MS);
				if (card.ok && card.undid !== undefined) undone.add(card.undid);
				item = {
					key: String(m.seq),
					seq: m.seq,
					from: "moosa",
					kind: "answer",
					body: card.body,
				};
			} else {
				const line = moosaBody(m.content);
				if (line !== null)
					item = { key: String(m.seq), seq: m.seq, from: "moosa", ...line };
			}
		} else if (userId !== undefined && m.senderId === userId) {
			const type = parseMoosaCard(m.content)?.type;
			if (type !== "confirm" && type !== "do" && type !== "undo") {
				const { text, viewing } = parseUserMessage(m.content);
				item = {
					key: String(m.seq),
					seq: m.seq,
					from: "me",
					kind: "message",
					body: text,
					...(viewing && { viewing: viewing.label }),
				};
			}
		}
		if (item)
			items.push(m.time === undefined ? item : { ...item, time: m.time });
	}
	let newestAsked = -1;
	for (const i of items) {
		if (i.card && isGoalAction(i.card.action))
			newestAsked = Math.max(newestAsked, i.card.asked);
	}
	for (const i of items) {
		const fresh = undoable.get(i.seq);
		if (undone.has(i.seq) && fresh !== undefined) i.undo = "done";
		else if (fresh) i.undo = "can";
		const card = i.card;
		if (!card) continue;
		const outcome = outcomes.get(i.seq);
		const expired = age(i.time) > MOOSA_PROPOSAL_TTL_MS;
		const superseded = isGoalAction(card.action) && card.asked < newestAsked;
		card.results = outcome?.count ?? 0;
		if (outcome?.ok) card.state = "done";
		else if (superseded || expired) card.state = "closed";
		else if (outcome) card.state = "failed";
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
		(i) => i.from === "moosa" && i.kind !== "message" && i.seq > ackSeq,
	);
}

export const THINKING_LINES: readonly (readonly [number, string])[] = [
	[0, "Thinking"],
	[4_000, "Looking through your purchases"],
	[10_000, "Checking the numbers"],
	[20_000, "Still on it, nearly there"],
	[40_000, "This one is taking a while, hang on"],
];

export function thinkingLine(elapsedMs: number): string {
	let line = THINKING_LINES[0][1];
	for (const [from, text] of THINKING_LINES) if (elapsedMs >= from) line = text;
	return line;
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
