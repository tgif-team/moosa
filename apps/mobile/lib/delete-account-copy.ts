// Copy for "Delete my data" in Settings (#120). Every line says only what the
// API's DELETE /api/account does; see docs/CONSENT.md "Delete my data".

export const deleteAccountCopy = {
	row: "Delete my data",
	rowDetail: "Your account and everything Moosa keeps",
	confirmTitle: "Delete all your data?",
	confirmMessage:
		"Moosa ends your bank connections, then deletes your account with your goals, purchases, scores, calendar, Pauses and your chats with Moosa. This can't be undone.",
	cancel: "Cancel",
	confirm: "Delete",
	doneTitle: "Your data is deleted",
	done: "Your account and everything in it are gone from Moosa, and you're signed out.",
	failedTitle: "Couldn't delete your data",
} as const;

/** What DELETE /api/account reports back. */
export type DeleteAccountResult = {
	bank: { ended: number; notEnded: number };
	chat: {
		kept: number;
		erasure: "completed" | "in_progress" | "waiting";
	};
};

const plural = (n: number, one: string, many: string) =>
	n === 1 ? `1 ${one}` : `${n} ${many}`;

/** The note after a deletion: what went, and anything still left honestly named. */
export function deletedMessage(result: DeleteAccountResult): string {
	const lines: string[] = [deleteAccountCopy.done];
	const { notEnded } = result.bank;
	if (notEnded > 0)
		lines.push(
			`Moosa couldn't reach Enable Banking to end ${plural(notEnded, "bank connection", "bank connections")}. You could withdraw access at enablebanking.com/data-sharing-consents.`,
		);
	const { kept, erasure } = result.chat;
	if (kept > 0)
		lines.push(
			`The chat service didn't let Moosa remove ${plural(kept, "chat message", "chat messages")}.`,
		);
	if (erasure === "in_progress")
		lines.push(
			"The chat service is still removing anything you wrote in chat.",
		);
	if (erasure === "waiting")
		lines.push(
			"Some of what you wrote in chat is waiting to be removed: the chat service has to keep it for now.",
		);
	return lines.join("\n\n");
}
