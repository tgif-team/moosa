import { and, db, eq, sql, transactions } from "@moosa/db";
import {
	MOOSA_SENDER_ID,
	type MoosaMessage,
	moosaMessageSchema,
} from "@moosa/shared";
import { habitRows, noticedHabitsFor } from "./store";

export const RENOTICE_EVERY_MS = 24 * 3_600_000;
export const RENOTICE_PURCHASES = 10;

export type HabitRowLite = {
	id: string;
	factKey: string;
	text: string;
	evidence: string;
	answer: string | null;
	createdAt: Date;
};

export function isDue(rows: HabitRowLite[], purchasesSince: number): boolean {
	if (rows.some((r) => r.answer === null)) return false;
	return rows.length === 0 || purchasesSince >= RENOTICE_PURCHASES;
}

const PREFIX = "I noticed something: ";
const SUFFIX = " Is that you?";

export function noticedLine(
	habit: { id: string; text: string; evidence: string },
	at: Date,
): MoosaMessage {
	const text = habit.text.slice(0, 300 - PREFIX.length - SUFFIX.length);
	return {
		v: 1,
		id: habit.id,
		kind: "noticed",
		body: `${PREFIX}${text}${SUFFIX}`,
		goalWords: null,
		evidence: habit.evidence || null,
		createdAt: at.toISOString(),
	};
}

export type RenoticeDeps = {
	rows: (userId: string) => Promise<HabitRowLite[]>;
	purchasesSince: (userId: string, since: Date) => Promise<number>;
	build: (userId: string, refresh: boolean) => Promise<unknown>;
	deliver: (userId: string, content: string) => Promise<unknown>;
	now: () => Date;
};

const defaults: RenoticeDeps = {
	rows: habitRows,
	purchasesSince: async (userId, since) => {
		const [r] = await db
			.select({ n: sql<number>`count(*)::int` })
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					sql`${transactions.occurredAt} > ${since.toISOString()}`,
				),
			);
		return r?.n ?? 0;
	},
	build: (userId, refresh) => noticedHabitsFor(userId, { refresh }),
	deliver: async (userId, content) => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		const roomId = inboxRoomId(userId);
		await dotwire.addRoomMembers(roomId, [userId, MOOSA_SENDER_ID]);
		return dotwire.sendAsUser(roomId, MOOSA_SENDER_ID, content);
	},
	now: () => new Date(),
};

export async function renotice(
	userId: string,
	over: Partial<RenoticeDeps> = {},
): Promise<"not_due" | "nothing_new" | "asked"> {
	const d = { ...defaults, ...over };
	try {
		const before = await d.rows(userId);
		const waiting = before.some((r) => r.answer === null);
		const newest = new Date(Math.max(0, ...before.map((r) => +r.createdAt)));
		const purchases =
			waiting || before.length === 0
				? 0
				: await d.purchasesSince(userId, newest);
		if (!isDue(before, purchases)) return "not_due";
		const known = new Set(before.map((r) => r.factKey));
		await d.build(userId, before.length > 0);
		const fresh = (await d.rows(userId)).find(
			(r) => r.answer === null && !known.has(r.factKey),
		);
		if (!fresh) return "nothing_new";
		await d.deliver(userId, JSON.stringify(noticedLine(fresh, d.now())));
		return "asked";
	} catch {
		console.warn("[habits] renotice failed");
		return "nothing_new";
	}
}

const lastCheck = new Map<string, number>();

export function noticeOnOpen(
	userId: string,
	now = Date.now(),
	run: (userId: string) => void = (id) => void renotice(id),
): boolean {
	const last = lastCheck.get(userId);
	if (last !== undefined && now - last < RENOTICE_EVERY_MS) return false;
	lastCheck.set(userId, now);
	run(userId);
	return true;
}

type Inbox = { seq: number; senderId: string; content: string }[];

const inboxDefaults = {
	messages: async (userId: string): Promise<Inbox> => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		const { messages } = await dotwire.getMessages(inboxRoomId(userId), {
			asUserId: userId,
			limit: 50,
		});
		return messages;
	},
	redact: async (userId: string, seq: number) => {
		const { dotwire, inboxRoomId } = await import("../../dotwire");
		return dotwire.redactMessage(inboxRoomId(userId), seq);
	},
};

const isNoticedFor = (content: string, habitId: string) => {
	try {
		const m = moosaMessageSchema.safeParse(JSON.parse(content));
		return m.success && m.data.kind === "noticed" && m.data.id === habitId;
	} catch {
		return false;
	}
};

export async function retireNoticed(
	userId: string,
	habitId: string,
	deps: {
		messages: (userId: string) => Promise<Inbox>;
		redact: (userId: string, seq: number) => Promise<unknown>;
	} = inboxDefaults,
): Promise<number> {
	try {
		const mine = (await deps.messages(userId)).filter(
			(m) => m.senderId === MOOSA_SENDER_ID && isNoticedFor(m.content, habitId),
		);
		const results = await Promise.allSettled(
			mine.map((m) => deps.redact(userId, m.seq)),
		);
		return results.filter((r) => r.status === "fulfilled").length;
	} catch {
		return 0;
	}
}
