import type { DotwireHostClient, ErasureMode } from "@dotwire/host";
import { db, eq, moosaMessages, user } from "@moosa/db";
import { Hono } from "hono";
import { auth } from "../auth";
import { dotwire, goalRoomId, inboxRoomId } from "../dotwire";
import { type BankClient, bankClient, readConfig } from "../lib/bank/client";
import { deleteConnection } from "../lib/bank/store";
import { clearRoom } from "../lib/chat-clear";

/**
 * Delete my data (#120): removes the signed-in user and everything held about
 * them, in this order:
 * 1. ends every bank session at Enable Banking (the disconnect from #46) and
 *    deletes what each connection added; a provider that can't be reached is
 *    counted, not a stop,
 * 2. clears the Ask Moosa and goal chat rooms (#119) and blanks Moosa's lines,
 * 3. asks the chat service to erase the user, their own messages deleted
 *    (`anonymize` only if it refuses `delete`),
 * 4. deletes the user row; every user table cascades from it, sign-in
 *    sessions and the password included, so the session ends with it.
 * The user is always the caller. Running it again is harmless: a step that
 * already ran finds nothing left to do.
 */

export type ChatEraser = Pick<
	DotwireHostClient,
	| "addRoomMembers"
	| "getMessages"
	| "redactMessage"
	| "eraseUser"
	| "listUserErasures"
>;

export type AccountDeps = {
	/** SEAM: tests sign in without a session cookie. */
	userId?: (headers: Headers) => Promise<string | null>;
	/** SEAM: tests fake Enable Banking. */
	bank?: () => BankClient;
	/** SEAM: tests fake the chat service. */
	chat?: ChatEraser;
};

export type ErasureState = "completed" | "in_progress" | "waiting";

export type DeleteAccountResponse = {
	deleted: true;
	/** Bank sessions ended at the provider, and those it couldn't end. */
	bank: { ended: number; notEnded: number };
	chat: {
		/** Messages removed from the Ask Moosa and goal chat rooms. */
		cleared: number;
		/** Messages the chat service refused to remove. */
		kept: number;
		/** Where the chat service's erasure of your own messages stands. */
		erasure: ErasureState;
	};
};

const sessionUser = async (headers: Headers) =>
	(await auth.api.getSession({ headers }))?.user.id ?? null;

/** With no Enable Banking settings a session can't be ended; it's counted. */
const configuredBank = () => {
	const config = readConfig();
	return bankClient(
		config ?? {
			appId: "",
			privateKey: "",
			redirectUrl: "",
			sandbox: false,
			allowedUserIds: [],
		},
	);
};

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

class ChatUnavailable extends Error {}

export function accountRouter(deps: AccountDeps = {}) {
	const chat = deps.chat ?? dotwire;
	const bankFor = deps.bank ?? configuredBank;

	/** Step 1: every bank session ended, its purchases removed. */
	async function endBankSessions(me: string) {
		const result = { ended: 0, notEnded: 0 };
		const rows = await db.query.bankConnections.findMany({
			where: (c, { eq }) => eq(c.userId, me),
		});
		if (rows.length === 0) return result;
		const client = bankFor();
		const recording: BankClient = {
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
		};
		for (const row of rows) await deleteConnection(recording, row);
		return result;
	}

	/** Step 2: both chat rooms cleared, Moosa's lines blanked. */
	async function clearChat(me: string, erasing: boolean) {
		const result = { cleared: 0, kept: 0 };
		// Already erasing (a repeat): the rooms were cleared before it started,
		// and the chat service now refuses to add the user back to read them.
		if (!erasing) {
			for (const room of [inboxRoomId(me), goalRoomId(me)]) {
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

	/** Step 3: the chat service deletes the user's own messages and role. */
	async function eraseChatUser(me: string): Promise<ErasureState> {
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

	return new Hono().delete("/", async (c) => {
		const me = await (deps.userId ?? sessionUser)(c.req.raw.headers);
		if (!me) return c.json({ error: "Sign in first." }, 401);

		const bank = await endBankSessions(me);

		let chatResult: { cleared: number; kept: number };
		let erasure: ErasureState;
		try {
			const erasing = (await chat.listUserErasures(me)).length > 0;
			chatResult = await clearChat(me, erasing);
			erasure = await eraseChatUser(me);
		} catch (e) {
			if (!(e instanceof ChatUnavailable))
				console.warn("[account] chat step failed", failureName(e));
			// The account stays, so trying again later finishes the job.
			return c.json(
				{
					error:
						"Moosa couldn't reach the chat service, so your account isn't deleted yet. You could try again in a moment.",
				},
				502,
			);
		}

		await db.delete(user).where(eq(user.id, me));

		const body: DeleteAccountResponse = {
			deleted: true,
			bank,
			chat: { ...chatResult, erasure },
		};
		return c.json(body, 200);
	});
}

export const account = accountRouter();
