import { inboxRefreshSchema } from "@moosa/shared";
import { inboxMessages, redactInbox } from "./inbox";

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
	const { seq } = await dotwire.sendSystemMessage(
		inboxRoomId(userId),
		REFRESH_CONTENT,
	);
	await Promise.allSettled(
		staleRefreshSeqs(await inboxMessages(userId), seq).map((s) =>
			redactInbox(userId, s),
		),
	);
};

export function refreshLater(userId: string, deliver = send): void {
	void (async () => deliver(userId))().catch(() => {});
}
