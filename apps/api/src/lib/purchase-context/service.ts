import { and, db, eq, purchaseContext } from "@moosa/db";
import type {
	PurchaseContext,
	PurchaseContextKind,
	PurchaseContextSource,
} from "@moosa/shared";
import { hiddenKeys, maskPeople } from "../money/store";
import { getUserGoals } from "../pause/goals";
import { REVIEW_TIME_ZONE } from "../review/load";
import { localParts } from "../score/util";
import { aiUsesPurchaseDetails } from "../settings";
import {
	CHAT_CONTEXT_CLOSED_MESSAGE,
	CHAT_CONTEXT_WINDOW_DAYS,
	CONTEXT_CLOSED_MESSAGE,
	CONTEXT_WINDOW_DAYS,
	contextOpen,
	dayIsSettled,
	goalWords,
	LATER_CONTEXT_CLOSED_MESSAGE,
	LATER_CONTEXT_WINDOW_DAYS,
	makeNoteClassifier,
	type NoteClassifier,
} from "./rules";

/**
 * Purchase context (#65): store, change and remove the user's answer for
 * one purchase. The single write path for every source: Today's card and
 * the transaction screen (#65) and, later, "Ask Moosa" (#70) with source
 * "chat". Points come from the kind in code (score/choices.ts); the AI may
 * only pick a kind from a note.
 */

type Row = typeof purchaseContext.$inferSelect;

export const toWire = (row: Row): PurchaseContext => ({
	kind: row.kind,
	note: row.note,
	source: row.source,
	decidedBy: row.decidedBy,
	updatedAt: row.updatedAt.toISOString(),
	...(row.late ? { late: true } : {}),
});

/** The kind that counts toward the day's score: a late answer never moves it. */
export const scoringKind = (row: Pick<Row, "late" | "kind" | "scoredKind">) =>
	row.late ? row.scoredKind : row.kind;

export type ContextDeps = {
	now?: () => Date;
	classify?: NoteClassifier;
	/** SEAM: the user's AI setting, read from the database by default. */
	aiOn?: (userId: string) => Promise<boolean>;
};

export type ContextResult =
	| {
			ok: true;
			context: PurchaseContext | null;
			/** #102: the purchase's local day (Europe/Budapest), whose score it moves. */
			date: string;
	  }
	| { ok: false; status: 400 | 404; error: string };

const dayOf = (at: Date) => localParts(at.toISOString(), REVIEW_TIME_ZONE).date;

async function ownTransaction(userId: string, transactionId: string) {
	return db.query.transactions.findFirst({
		where: (t, { and, eq }) =>
			and(eq(t.id, transactionId), eq(t.userId, userId)),
	});
}

export async function getPurchaseContext(
	transactionId: string,
): Promise<PurchaseContext | null> {
	const row = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, transactionId),
	});
	// An emptied late row only keeps the settled score; it is no answer.
	return row && (row.kind || row.note) ? toWire(row) : null;
}

/** The note and the purchase, its day's calendar kinds and the goals, to the AI. */
async function classifyNote(
	userId: string,
	tx: NonNullable<Awaited<ReturnType<typeof ownTransaction>>>,
	note: string,
	classify: NoteClassifier,
): Promise<PurchaseContextKind | null> {
	const day = dayOf(tx.occurredAt);
	const lo = new Date(tx.occurredAt.getTime() - 26 * 3_600_000);
	const hi = new Date(tx.occurredAt.getTime() + 26 * 3_600_000);
	const [events, goals] = await Promise.all([
		db.query.calendarEvents.findMany({
			columns: { kind: true, startsAt: true },
			where: (e, { and, eq, gte, lt }) =>
				and(eq(e.userId, userId), gte(e.startsAt, lo), lt(e.startsAt, hi)),
		}),
		getUserGoals(userId),
	]);
	const calendarKinds = [
		...new Set(
			events
				.filter(
					(e) =>
						localParts(e.startsAt.toISOString(), REVIEW_TIME_ZONE).date === day,
				)
				.map((e) => e.kind),
		),
	].sort();
	// #199: a private person's name never reaches the AI.
	const [seen = tx] = maskPeople([tx], await hiddenKeys(userId));
	try {
		return await classify({
			note,
			purchase: {
				merchant: seen.merchantName ?? seen.merchantRaw,
				amount: tx.amount,
				currency: tx.currency,
				category: tx.category,
			},
			calendarKinds,
			goals: goalWords(goals),
		});
	} catch {
		return null;
	}
}

/**
 * PUT semantics with a patch body: `kind` sets the answer (decided by the
 * user); `note` sets the note (null or empty clears it). A note alone keeps
 * a kind the user picked; otherwise, with the AI setting on, the AI picks
 * the closest kind, and with it off, no key or no clear answer the note is
 * kept with no kind (no points change).
 */
export async function savePurchaseContext(
	userId: string,
	transactionId: string,
	body: { kind?: PurchaseContextKind; note?: string | null },
	source: PurchaseContextSource,
	deps: ContextDeps = {},
): Promise<ContextResult> {
	const tx = await ownTransaction(userId, transactionId);
	if (!tx) return { ok: false, status: 404, error: "Transaction not found" };
	const now = (deps.now ?? (() => new Date()))();
	const chat = source === "chat";
	const later = source === "later";
	if (
		!contextOpen(
			tx.occurredAt,
			now,
			later
				? LATER_CONTEXT_WINDOW_DAYS
				: chat
					? CHAT_CONTEXT_WINDOW_DAYS
					: CONTEXT_WINDOW_DAYS,
		)
	)
		return {
			ok: false,
			status: 400,
			error: later
				? LATER_CONTEXT_CLOSED_MESSAGE
				: chat
					? CHAT_CONTEXT_CLOSED_MESSAGE
					: CONTEXT_CLOSED_MESSAGE,
		};
	const existing = await db.query.purchaseContext.findFirst({
		where: (c, { eq }) => eq(c.transactionId, transactionId),
	});
	const note =
		body.note === undefined
			? (existing?.note ?? null)
			: body.note?.trim() || null;
	let kind: PurchaseContextKind | null;
	let decidedBy: "user" | "ai" = "user";
	if (body.kind !== undefined) kind = body.kind;
	else if (existing?.kind && existing.decidedBy === "user")
		kind = existing.kind;
	else if (note && (await (deps.aiOn ?? aiUsesPurchaseDetails)(userId))) {
		kind = await classifyNote(
			userId,
			tx,
			note,
			deps.classify ?? makeNoteClassifier(),
		);
		if (kind) decidedBy = "ai";
	} else kind = null;
	const settled = dayIsSettled(dayOf(tx.occurredAt), now);
	// A late answer teaches, but the day keeps the kind it was scored with.
	const late = settled || existing?.late === true;
	const scoredKind = late ? (existing ? scoringKind(existing) : null) : null;
	if (kind === null && note === null) {
		if (late && scoredKind) {
			// Keep the row so the settled score does not move.
			await db
				.update(purchaseContext)
				.set({ kind: null, note: null, late: true, scoredKind, updatedAt: now })
				.where(eq(purchaseContext.transactionId, transactionId));
			return { ok: true, context: null, date: dayOf(tx.occurredAt) };
		}
		await db
			.delete(purchaseContext)
			.where(eq(purchaseContext.transactionId, transactionId));
		return { ok: true, context: null, date: dayOf(tx.occurredAt) };
	}
	const values = {
		kind,
		note,
		source,
		decidedBy,
		updatedAt: now,
		late,
		scoredKind,
	};
	const [row] = await db
		.insert(purchaseContext)
		.values({ ...values, transactionId, userId, createdAt: now })
		.onConflictDoUpdate({ target: purchaseContext.transactionId, set: values })
		.returning();
	return { ok: true, context: toWire(row as Row), date: dayOf(tx.occurredAt) };
}

export async function deletePurchaseContext(
	userId: string,
	transactionId: string,
	deps: Pick<ContextDeps, "now"> & { source?: PurchaseContextSource } = {},
): Promise<ContextResult> {
	const tx = await ownTransaction(userId, transactionId);
	if (!tx) return { ok: false, status: 404, error: "Transaction not found" };
	const now = (deps.now ?? (() => new Date()))();
	const later = deps.source === "later";
	// #197: a chat answer reaches 7 days back, so it can be removed as long.
	// The deck's Undo ("later") removes at any age the deck can answer.
	if (
		!contextOpen(
			tx.occurredAt,
			now,
			later ? LATER_CONTEXT_WINDOW_DAYS : CHAT_CONTEXT_WINDOW_DAYS,
		)
	)
		return {
			ok: false,
			status: 400,
			error: later ? LATER_CONTEXT_CLOSED_MESSAGE : CHAT_CONTEXT_CLOSED_MESSAGE,
		};
	const date = dayOf(tx.occurredAt);
	const where = and(
		eq(purchaseContext.transactionId, transactionId),
		eq(purchaseContext.userId, userId),
	);
	const existing = await db.query.purchaseContext.findFirst({
		where: (c, { and, eq }) =>
			and(eq(c.transactionId, transactionId), eq(c.userId, userId)),
	});
	// Never hard-delete a row whose score-kind still matters on a settled day.
	const keep =
		existing && (existing.late || dayIsSettled(date, now))
			? scoringKind(existing)
			: null;
	if (existing && keep) {
		await db
			.update(purchaseContext)
			.set({
				kind: null,
				note: null,
				late: true,
				scoredKind: keep,
				updatedAt: now,
			})
			.where(where);
		return { ok: true, context: null, date };
	}
	await db.delete(purchaseContext).where(where);
	return { ok: true, context: null, date };
}

export async function restorePurchaseContext(
	userId: string,
	transactionId: string,
	note: string,
	deps: Pick<ContextDeps, "now"> = {},
): Promise<ContextResult> {
	const tx = await ownTransaction(userId, transactionId);
	if (!tx) return { ok: false, status: 404, error: "Transaction not found" };
	const now = (deps.now ?? (() => new Date()))();
	if (!contextOpen(tx.occurredAt, now, CHAT_CONTEXT_WINDOW_DAYS))
		return { ok: false, status: 400, error: CHAT_CONTEXT_CLOSED_MESSAGE };
	const values = {
		kind: null,
		note,
		source: "chat" as const,
		decidedBy: "user" as const,
		updatedAt: now,
	};
	const [row] = await db
		.insert(purchaseContext)
		.values({ ...values, transactionId, userId, createdAt: now })
		.onConflictDoUpdate({ target: purchaseContext.transactionId, set: values })
		.returning();
	return { ok: true, context: toWire(row as Row), date: dayOf(tx.occurredAt) };
}
