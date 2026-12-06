import { createHash } from "node:crypto";
import { DotwireHostClient, PresendResult } from "@dotwire/host";
import { db } from "@moosa/db";
import { MOOSA_SENDER_ID } from "@moosa/shared";
import { conversationPostSend } from "./lib/conversations/post-send";
import { goalChatLater } from "./lib/goal-chat";
import { maskSwears } from "./lib/mask";
import { askLater } from "./lib/moosa/ask";
import {
	confirmLater,
	doLater,
	inboxRoute,
	undoLater,
} from "./lib/moosa/confirm";
import { moosaPostSend } from "./lib/moosa/push";

const roomIdFor = (prefix: string, userId: string) => {
	const h = createHash("sha256").update(`${prefix}:${userId}`).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export const inboxRoomId = (userId: string) => roomIdFor("inbox", userId);

export const goalRoomId = (userId: string) => roomIdFor("goals", userId);

export const dotwire: DotwireHostClient = new DotwireHostClient({
	baseUrl: process.env.DOTWIRE_URL as string,
	issuer: process.env.DOTWIRE_ISSUER as string,
	audience: process.env.DOTWIRE_AUDIENCE as string,
	keyId: process.env.DOTWIRE_KEY_ID as string,
	privateKeyPem: process.env.DOTWIRE_PRIVATE_KEY_PEM as string,
	webhookSecret: process.env.DOTWIRE_WEBHOOK_SECRET,
	presend: ({ content }) => PresendResult.accept(maskSwears(content)),
	postSend: async (ctx) => {
		const { roomId, seq, senderUserId } = ctx;
		// #263: a Moosa conversation room answers inside that room only.
		if (await conversationPostSend(ctx).catch(() => false)) return;
		if (senderUserId === MOOSA_SENDER_ID) return moosaPostSend(ctx);
		if (roomId === inboxRoomId(senderUserId)) {
			const r = inboxRoute(ctx.content);
			if (r.to === "confirm") return confirmLater(senderUserId, r.seq, r.goal);
			if (r.to === "do") return doLater(senderUserId, r.action, seq);
			if (r.to === "undo") return undoLater(senderUserId, r.seq, seq);
			return askLater(senderUserId, ctx.content, seq);
		}
		if (roomId === goalRoomId(senderUserId))
			return goalChatLater(senderUserId, ctx.content, seq);
		const dm = await db.query.dms.findFirst({
			where: (d, { eq }) => eq(d.id, roomId),
		});
		if (!dm) return;
		const recipient = dm.userA === senderUserId ? dm.userB : dm.userA;
		await dotwire.sendSystemMessage(
			inboxRoomId(recipient),
			JSON.stringify({ roomId, senderId: senderUserId, seq }),
		);
	},
});

const TOKEN_TTL_MS = 15 * 60_000;
const tokens = new Map<string, { token: string; expiresAt: number }>();

export async function memberToken(userId: string) {
	const now = Date.now();
	const cached = tokens.get(userId);
	if (cached && cached.expiresAt - now > 60_000) return cached.token;
	const token = await dotwire.mintToken(userId, { role: "member", ttl: "15m" });
	for (const [id, entry] of tokens) {
		if (entry.expiresAt > now) break;
		tokens.delete(id);
	}
	tokens.delete(userId);
	tokens.set(userId, { token, expiresAt: now + TOKEN_TTL_MS });
	return token;
}
