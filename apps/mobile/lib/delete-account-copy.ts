import { formatDate, localDate } from "./display";

// Copy for "Delete my data" (#120). Every line says only what the API does:
// POST /api/account/deletion ends the bank sessions and signs you out now,
// the account is deleted after 7 days, and signing in before then can undo
// it. See docs/CONSENT.md "Delete my data".

export const deleteAccountCopy = {
	row: "Delete my data",
	rowDetail: "Your account and everything Moosa keeps",
	confirmTitle: "Delete all your data?",
	confirmMessage:
		"Moosa ends your bank connections and signs you out now. After 7 days your account is deleted with your goals, purchases, scores, calendar, Pauses and your chats with Moosa, and that can't be undone. Changed your mind? Sign in again before then.",
	cancel: "Cancel",
	confirm: "Delete",
	failedTitle: "Couldn't delete your data",
	keep: "Keep my account",
	signOut: "Sign out",
	keepFailed: "Couldn't keep your account. You could try again in a moment.",
	keptTitle: "Your account stays",
} as const;

/** "12 December 2026" for an ISO deadline, as the server's days run. */
export const deletionDate = (deleteAt: string) =>
	formatDate(localDate(new Date(deleteAt)));

const plural = (n: number, one: string, many: string) =>
	n === 1 ? `1 ${one}` : `${n} ${many}`;

/** The alert right after asking: when, how to undo, any bank left open. */
export function requestedAlert(result: {
	deletion: { deleteAt: string };
	bank: { notEnded: number };
}): { title: string; message: string } {
	const lines = [
		`You're signed out. To keep your account, sign in again before ${deletionDate(result.deletion.deleteAt)}.`,
	];
	const { notEnded } = result.bank;
	if (notEnded > 0)
		lines.push(
			`Moosa couldn't reach Enable Banking to end ${plural(notEnded, "bank connection", "bank connections")}. You could withdraw access at enablebanking.com/data-sharing-consents.`,
		);
	return {
		title: `Your data will be deleted on ${deletionDate(result.deletion.deleteAt)}`,
		message: lines.join("\n\n"),
	};
}

/** The screen a signed-in user sees while the deletion waits. */
export function pendingScreen(deletion: {
	deleteAt: string;
	banksEnded: number;
}): { title: string; body: string; bank: string | null } {
	return {
		title: `Your data will be deleted on ${deletionDate(deletion.deleteAt)}`,
		body: "You asked Moosa to delete your account. If you keep it, nothing more is deleted.",
		bank:
			deletion.banksEnded > 0
				? "Your bank stays disconnected, and the purchases it brought in are gone. Connect your bank again in Settings."
				: null,
	};
}

/** The note after keeping the account. */
export const keptMessage = (banksEnded: number) =>
	banksEnded > 0
		? "Nothing more will be deleted. Your bank stays disconnected: connect your bank again in Settings."
		: "Nothing more will be deleted.";
