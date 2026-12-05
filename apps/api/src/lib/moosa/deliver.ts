import { MOOSA_SENDER_ID } from "@moosa/shared";

/** Sends one message from Moosa into the user's Ask Moosa thread. */
export async function deliverAsMoosa(
	userId: string,
	content: string,
): Promise<unknown> {
	const { dotwire, inboxRoomId } = await import("../../dotwire");
	const roomId = inboxRoomId(userId);
	await dotwire.addRoomMembers(roomId, [userId, MOOSA_SENDER_ID]);
	return dotwire.sendAsUser(roomId, MOOSA_SENDER_ID, content);
}
