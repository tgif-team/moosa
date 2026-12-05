import { db, eq, moosaMessages, pushTokens } from "@moosa/db";
import {
	MOOSA_SENDER_ID,
	type MoosaMessage,
	moosaMessageSchema,
} from "@moosa/shared";
import { isPendingDeletion } from "../pending-deletion";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";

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

/** One push to every device the user registered. Returns how many it was sent to. */
export async function pushToUser(
	userId: string,
	push: { body: string; data: Record<string, unknown> },
	deps: PushDeps = {},
): Promise<number> {
	try {
		// Its push tokens were removed at the request too; a failed lookup
		// doesn't silence everyone else.
		const pending = await (deps.pending ?? isPendingDeletion)(userId).catch(
			() => false,
		);
		if (pending) return 0;
		const tokens = await (deps.tokens ?? tokensOf)(userId);
		if (tokens.length === 0) return 0;
		const res = await (deps.fetch ?? fetch)(EXPO_URL, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json",
			},
			body: JSON.stringify(
				tokens.map((to) => ({
					to,
					title: "Moosa",
					body: push.body,
					data: push.data,
					sound: "default",
				})),
			),
			signal: AbortSignal.timeout(5000),
		});
		const json = (await res.json()) as {
			data?: { status: string; details?: { error?: string } }[];
		};
		const drop = deps.dropToken ?? dropFromDb;
		for (const [i, r] of (json.data ?? []).entries()) {
			if (r.details?.error === "DeviceNotRegistered" && tokens[i])
				await drop(tokens[i]);
		}
		return tokens.length;
	} catch {
		console.error("[moosa] push failed");
		return 0;
	}
}

export async function pushNudge(
	userId: string,
	message: MoosaMessage,
	deps: PushDeps = {},
): Promise<void> {
	await pushToUser(
		userId,
		{ body: message.body, data: { id: message.id } },
		deps,
	);
}

const ownerFromDb = async (messageId: string) =>
	(
		await db
			.select({ userId: moosaMessages.userId })
			.from(moosaMessages)
			.where(eq(moosaMessages.id, messageId))
			.limit(1)
	)[0]?.userId ?? null;

export async function moosaPostSend(
	ctx: {
		roomId: string;
		seq: number;
		time: string;
		content: string;
		senderUserId: string;
	},
	deps: {
		ownerOf?: (messageId: string) => Promise<string | null>;
		push?: typeof pushNudge;
	} = {},
): Promise<void> {
	try {
		if (ctx.senderUserId !== MOOSA_SENDER_ID) return;
		const parsed = moosaMessageSchema.safeParse(JSON.parse(ctx.content));
		if (!parsed.success || parsed.data.kind !== "nudge") return;
		const userId = await (deps.ownerOf ?? ownerFromDb)(parsed.data.id);
		if (userId) await (deps.push ?? pushNudge)(userId, parsed.data);
	} catch {
		console.error("[moosa] push failed");
	}
}
