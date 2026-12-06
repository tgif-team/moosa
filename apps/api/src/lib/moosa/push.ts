import {
	db,
	eq,
	type MoosaTrigger,
	moosaMessages,
	pushTokens,
	transactionFlags,
} from "@moosa/db";
import {
	MOOSA_SENDER_ID,
	type MoosaMessage,
	moosaMessageSchema,
	type NotificationData,
} from "@moosa/shared";
import { type Notification, notify } from "../notify/notify";
import { isPendingDeletion } from "../pending-deletion";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
/** Expo takes at most this many messages in one request. */
const BATCH_SIZE = 100;

type PushDeps = {
	/** An account waiting to be deleted gets no pushes (#120). */
	pending?: (userId: string) => Promise<boolean>;
	tokens?: (userId: string) => Promise<string[]>;
	fetch?: typeof fetch;
	dropToken?: (token: string) => Promise<void>;
};

const tokensOf = async (userId: string) =>
	(
		await db
			.select({ token: pushTokens.token })
			.from(pushTokens)
			.where(eq(pushTokens.userId, userId))
	).map((r) => r.token);

const dropFromDb = async (token: string) => {
	await db.delete(pushTokens).where(eq(pushTokens.token, token));
};

/**
 * One push to every device the user registered, sent as it is: the rules
 * about when to push are `notify`'s (lib/notify). Returns how many devices it
 * was sent to.
 */
export async function pushToUser(
	userId: string,
	push: { body: string; data: Record<string, unknown> },
	deps: PushDeps = {},
): Promise<number> {
	let sent = 0;
	try {
		// Its push tokens were removed at the request too; a failed lookup
		// doesn't silence everyone else.
		const pending = await (deps.pending ?? isPendingDeletion)(userId).catch(
			() => false,
		);
		if (pending) return 0;
		const tokens = await (deps.tokens ?? tokensOf)(userId);
		const drop = deps.dropToken ?? dropFromDb;
		for (let from = 0; from < tokens.length; from += BATCH_SIZE) {
			const batch = tokens.slice(from, from + BATCH_SIZE);
			const res = await (deps.fetch ?? fetch)(EXPO_URL, {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					Accept: "application/json",
				},
				body: JSON.stringify(
					batch.map((to) => ({
						to,
						title: "Moosa",
						body: push.body,
						data: push.data,
						sound: "default",
						// The Android channel the app creates before asking permission.
						channelId: "default",
					})),
				),
				signal: AbortSignal.timeout(5000),
			});
			const json = (await res.json()) as {
				data?: { status: string; details?: { error?: string } }[];
			};
			sent += batch.length;
			for (const [i, r] of (json.data ?? []).entries()) {
				if (r.details?.error === "DeviceNotRegistered" && batch[i])
					await drop(batch[i]);
			}
		}
		return sent;
	} catch {
		console.error("[moosa] push failed");
		return sent;
	}
}

/** A nudge sent as it is, with no rules: what a rehearsal needs. */
export async function pushNudge(
	userId: string,
	message: MoosaMessage,
	deps: PushDeps = {},
	data: NotificationData = {
		type: "nudge",
		messageId: message.id,
		category: null,
	},
): Promise<void> {
	await pushToUser(userId, { body: message.body, data }, deps);
}

type MessageRow = {
	userId: string;
	trigger: MoosaTrigger;
	decision: Record<string, unknown> | null;
};

const rowFromDb = async (messageId: string): Promise<MessageRow | null> =>
	(
		await db
			.select({
				userId: moosaMessages.userId,
				trigger: moosaMessages.trigger,
				decision: moosaMessages.decision,
			})
			.from(moosaMessages)
			.where(eq(moosaMessages.id, messageId))
			.limit(1)
	)[0] ?? null;

const fixedCostFromDb = async (transactionId: string) =>
	(
		await db
			.select({ fixedCost: transactionFlags.fixedCost })
			.from(transactionFlags)
			.where(eq(transactionFlags.transactionId, transactionId))
			.limit(1)
	)[0]?.fixedCost ?? false;

/** The category a nudge is about, where its decision holds one. */
const categoryOf = (row: MessageRow) =>
	typeof row.decision?.outcome === "string" && row.decision.outcome
		? row.decision.outcome
		: null;

/** What `notify` is asked to send for a stored message; null for none. */
async function notificationFor(
	message: MoosaMessage,
	row: MessageRow,
	fixedCost: (transactionId: string) => Promise<boolean>,
): Promise<Notification | null> {
	const { body, id: messageId } = message;
	const { trigger } = row;
	const category = categoryOf(row);
	if (message.kind === "purchase") {
		if (trigger.type !== "purchase") return null;
		const { transactionId } = trigger;
		// Rent or a subscription needs no "what was this?".
		if (await fixedCost(transactionId)) return null;
		return {
			type: "purchase",
			key: transactionId,
			body,
			data: { type: "purchase", transactionId },
		};
	}
	if (trigger.type === "pattern") {
		const { patternId, day } = trigger;
		return {
			type: "pattern",
			key: `${patternId}:${day}`,
			body,
			data: {
				type: "pattern",
				messageId,
				patternId,
				category: category ?? "other",
			},
		};
	}
	return {
		type: "nudge",
		key: messageId,
		body,
		data: { type: "nudge", messageId, category },
	};
}

/** Pushes Moosa's nudges and purchase messages once they are in the chat. */
export async function moosaPostSend(
	ctx: {
		roomId: string;
		seq: number;
		time: string;
		content: string;
		senderUserId: string;
	},
	deps: {
		rowOf?: (messageId: string) => Promise<MessageRow | null>;
		fixedCost?: (transactionId: string) => Promise<boolean>;
		notify?: typeof notify;
		/** Only for demo messages. */
		push?: typeof pushNudge;
	} = {},
): Promise<void> {
	try {
		if (ctx.senderUserId !== MOOSA_SENDER_ID) return;
		const parsed = moosaMessageSchema.safeParse(JSON.parse(ctx.content));
		if (!parsed.success) return;
		const message = parsed.data;
		if (message.kind !== "nudge" && message.kind !== "purchase") return;
		const row = await (deps.rowOf ?? rowFromDb)(message.id);
		if (!row) return;
		// A rehearsal pushes at once: no quiet hours, switches or limits
		// (rehearsals happen at night).
		if (row.trigger.type === "demo") {
			await (deps.push ?? pushNudge)(
				row.userId,
				message,
				{},
				{
					type: "nudge",
					messageId: message.id,
					category: categoryOf(row),
				},
			);
			return;
		}
		const event = await notificationFor(
			message,
			row,
			deps.fixedCost ?? fixedCostFromDb,
		);
		if (event) await (deps.notify ?? notify)(row.userId, event);
	} catch {
		console.error("[moosa] push failed");
	}
}
