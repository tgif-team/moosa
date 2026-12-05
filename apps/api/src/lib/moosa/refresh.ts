import { inboxRefreshSchema } from "@moosa/shared";

export const REFRESH_CONTENT = JSON.stringify({ type: "refresh" });

export function staleRefreshSeqs(
	messages: { seq: number; senderId: string; content: string }[],
	newest: number,
): number[] {
	return messages
		.filter((m) => {
			if (m.senderId !== "system" || m.seq >= newest) return false;
			try {
				return inboxRefreshSchema.safeParse(JSON.parse(m.content)).success;
			} catch {
				return false;
			}
		})
		.map((m) => m.seq);
}

const send = async (userId: string) => {
	const { dotwire, inboxRoomId } = await import("../../dotwire");
	const room = inboxRoomId(userId);
	const { seq } = await dotwire.sendSystemMessage(room, REFRESH_CONTENT);
	const { messages } = await dotwire.getMessages(room, {
		asUserId: userId,
		limit: 50,
	});
	await Promise.allSettled(
		staleRefreshSeqs(messages, seq).map((s) => dotwire.redactMessage(room, s)),
	);
};

export function refreshLater(userId: string, deliver = send): void {
	void (async () => deliver(userId))().catch(() => {});
}
