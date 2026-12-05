// The user's inbox room as the server reads and redacts it. dotwire is loaded
// on use, so importing this needs no dotwire settings.

export async function inboxMessages(userId: string) {
	const { dotwire, inboxRoomId } = await import("../../dotwire");
	const { messages } = await dotwire.getMessages(inboxRoomId(userId), {
		asUserId: userId,
		limit: 50,
	});
	return messages;
}

export async function redactInbox(userId: string, seq: number) {
	const { dotwire, inboxRoomId } = await import("../../dotwire");
	return dotwire.redactMessage(inboxRoomId(userId), seq);
}
