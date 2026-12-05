export const REFRESH_CONTENT = JSON.stringify({ type: "refresh" });

const send = async (userId: string) => {
	const { dotwire, inboxRoomId } = await import("../../dotwire");
	await dotwire.sendSystemMessage(inboxRoomId(userId), REFRESH_CONTENT);
};

export function refreshLater(userId: string, deliver = send): void {
	void (async () => deliver(userId))().catch(() => {});
}
