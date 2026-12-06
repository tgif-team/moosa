import type { DotwireHostClient, ErasureMode } from "@dotwire/host";
import {
	accountDeletions,
	db,
	eq,
	moosaMessages,
	pushTokens,
	session,
	sql,
	user,
} from "@moosa/db";
import { dotwire, goalRoomId, inboxRoomId } from "../dotwire";
import {
	asSetup,
	type BankClient,
	type BankSetup,
	bankClient,
	NO_CONFIG,
	readSetups,
} from "./bank/client";
import { deleteConnection } from "./bank/store";
import { clearRoom } from "./chat-clear";
import { conversationRooms } from "./conversations/store";
import { type PendingDeletion, pendingDeletion } from "./pending-deletion";

export {
	isPendingDeletion,
	type PendingDeletion,
	pendingDeletion,
	pendingDeletionIds,
} from "./pending-deletion";

/**
 * Delete my data (#120). Asking for it ends every bank session, stops pushes
 * and signs the user out everywhere; the rest stays for GRACE_DAYS, so
 * signing in before then can undo it. After that the hourly sweep deletes
 * the account for good: chats cleared, the chat service erases the user,
 * then the user row goes, and every user table with it.
 */

export const GRACE_DAYS = 7;
const DAY_MS = 86_400_000;
const SWEEP_EVERY_MS = 3_600_000;

export type ChatEraser = Pick<
	DotwireHostClient,
	| "addRoomMembers"
	| "getMessages"
	| "redactMessage"
	| "eraseUser"
	| "listUserErasures"
>;

export type DeletionDeps = {
	/** SEAM: tests fake Enable Banking. */
	bank?: () => BankClient;
	/** SEAM: tests fake the chat service. */
	chat?: ChatEraser;
};

export type BankEnded = { ended: number; notEnded: number };
export type ErasureState = "completed" | "in_progress" | "waiting";

export type DeletedAccount = {
	bank: BankEnded;
	chat: { cleared: number; kept: number; erasure: ErasureState };
};

/** The chat service couldn't be reached: nothing past the bank step ran. */
export class ChatUnavailable extends Error {
	override name = "ChatUnavailable";
}

/**
 * The application the connection was made with (#74), so the session ends at
 * the bank. With no settings for it a session can't be ended; it's counted.
 */
const configuredBank = (setup: BankSetup) =>
	bankClient(readSetups()[setup] ?? NO_CONFIG);

const failureName = (e: unknown) =>
	(e as { kind?: string })?.kind ?? (e instanceof Error ? e.name : "error");

/** A refusal of the request itself, not an outage: try the other mode. */
const isRefusal = (e: unknown) => {
	const status = (e as { status?: number })?.status;
	return (
		typeof status === "number" &&
		status >= 400 &&
		status < 500 &&
		status !== 401 &&
		status !== 429
	);
};

/** Every bank session ended at the provider, its purchases removed. */
export async function endBankSessions(
	me: string,
	deps: DeletionDeps = {},
): Promise<BankEnded> {
	const result = { ended: 0, notEnded: 0 };
	const rows = await db.query.bankConnections.findMany({
		where: (c, { eq }) => eq(c.userId, me),
	});
	if (rows.length === 0) return result;
	const recording = (client: BankClient): BankClient => ({
		...client,
		deleteSession: (id) =>
			client.deleteSession(id).then(
				(r) => {
					result.ended++;
					return r;
				},
				(e) => {
					result.notEnded++;
					console.warn("[account] bank session not ended", failureName(e));
					throw e;
				},
			),
	});
	for (const row of rows) {
		const client = deps.bank ? deps.bank() : configuredBank(asSetup(row.setup));
		await deleteConnection(recording(client), row);
	}
	return result;
}

/**
 * Records the request (a repeat keeps the first deadline), ends every bank
 * session, drops push tokens and signs the user out on every device.
 */
export async function requestDeletion(
	me: string,
	deps: DeletionDeps = {},
	now = new Date(),
): Promise<{ deletion: PendingDeletion; bank: BankEnded }> {
	await db
		.insert(accountDeletions)
		.values({
			userId: me,
			requestedAt: now,
			deleteAt: new Date(now.getTime() + GRACE_DAYS * DAY_MS),
		})
		.onConflictDoNothing();
	const bank = await endBankSessions(me, deps);
	const removed = bank.ended + bank.notEnded;
	if (removed > 0)
		await db
			.update(accountDeletions)
			.set({ banksEnded: sql`${accountDeletions.banksEnded} + ${removed}` })
			.where(eq(accountDeletions.userId, me));
	await db.delete(pushTokens).where(eq(pushTokens.userId, me));
	await db.delete(session).where(eq(session.userId, me));
	const deletion = await pendingDeletion(me);
	if (!deletion) throw new Error("deletion not recorded");
	return { deletion, bank };
}

/** Undo: the account stays. Bank connections stay ended. */
export async function cancelDeletion(me: string): Promise<void> {
	await db.delete(accountDeletions).where(eq(accountDeletions.userId, me));
}

/** Both chat rooms cleared, Moosa's lines blanked. */
async function clearChat(chat: ChatEraser, me: string, erasing: boolean) {
	const result = { cleared: 0, kept: 0 };
	// Already erasing (a repeat): the rooms were cleared before it started,
	// and the chat service now refuses to add the user back to read them.
	if (!erasing) {
		// #263: every Moosa conversation room too.
		const conversations = await conversationRooms(me);
		for (const room of [inboxRoomId(me), goalRoomId(me), ...conversations]) {
			try {
				// A user who never opened a chat has no room to read yet.
				await chat.addRoomMembers(room, [me]);
				const r = await clearRoom(chat, room, me);
				result.cleared += r.cleared;
				result.kept += r.failed;
			} catch (e) {
				console.warn("[account] chat clear failed", failureName(e));
				throw new ChatUnavailable();
			}
		}
	}
	await db
		.update(moosaMessages)
		.set({ body: "" })
		.where(eq(moosaMessages.userId, me));
	return result;
}

/** The chat service deletes the user's own messages and role. */
async function eraseChatUser(
	chat: ChatEraser,
	me: string,
): Promise<ErasureState> {
	const start = async (mode: ErasureMode) =>
		(await chat.eraseUser(me, { mode })).status;
	let status: string;
	try {
		status = await start("delete");
	} catch (e) {
		if (!isRefusal(e)) {
			console.warn("[account] chat erasure failed", failureName(e));
			throw new ChatUnavailable();
		}
		console.warn("[account] delete refused, anonymizing", failureName(e));
		try {
			status = await start("anonymize");
		} catch (e2) {
			console.warn("[account] chat erasure failed", failureName(e2));
			throw new ChatUnavailable();
		}
	}
	return status === "completed" || status === "waiting"
		? status
		: "in_progress";
}

/**
 * Deletes the account for good: bank sessions ended (again, in case), both
 * chats cleared, the chat service asked to erase the user with `delete`
 * (`anonymize` only if it refuses), then the user row and every user table
 * with it. Throws ChatUnavailable before the row goes if the chat service
 * can't be reached, so a later run finishes it. Running it twice is harmless.
 */
export async function deleteAccountNow(
	me: string,
	deps: DeletionDeps = {},
): Promise<DeletedAccount> {
	const chat = deps.chat ?? dotwire;
	const bank = await endBankSessions(me, deps);
	let erasing: boolean;
	try {
		erasing = (await chat.listUserErasures(me)).length > 0;
	} catch (e) {
		console.warn("[account] chat erasures unreadable", failureName(e));
		throw new ChatUnavailable();
	}
	const cleared = await clearChat(chat, me, erasing);
	const erasure = await eraseChatUser(chat, me);
	await db.delete(user).where(eq(user.id, me));
	return { bank, chat: { ...cleared, erasure } };
}

/** Deletes every account whose grace period has ended. Never throws per user. */
export async function sweepDeletions(
	deps: DeletionDeps = {},
	now = new Date(),
): Promise<{ deleted: string[]; failed: string[] }> {
	const due = await db
		.select({ userId: accountDeletions.userId })
		.from(accountDeletions)
		.where(sql`${accountDeletions.deleteAt} <= ${now.toISOString()}`);
	const result = { deleted: [] as string[], failed: [] as string[] };
	for (const { userId } of due) {
		try {
			await deleteAccountNow(userId, deps);
			result.deleted.push(userId);
		} catch (e) {
			// Stays pending: the next sweep tries again.
			console.warn("[account] deletion postponed", failureName(e));
			result.failed.push(userId);
		}
	}
	return result;
}

/** Runs the sweep once now and then every hour. */
export function startDeletionSchedule() {
	const tick = () =>
		sweepDeletions()
			.then((r) => {
				if (r.deleted.length || r.failed.length)
					console.info(
						`[account] sweep deleted ${r.deleted.length}, postponed ${r.failed.length}`,
					);
			})
			.catch((e) => console.warn(`deletion sweep skipped: ${failureName(e)}`));
	void tick();
	setInterval(tick, SWEEP_EVERY_MS).unref();
}
