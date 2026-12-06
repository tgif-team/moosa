/**
 * Wording shown before and around the bank login (#46). Screens import from
 * here and don't hard-code it. Every claim is checked against the server
 * (apps/api/src/routes/bank.ts, apps/api/src/lib/bank/*): 89 days of history,
 * refresh on open and every 6 hours, purchases only, last 4 digits and a hash
 * per account, consent of 90 days at most, disconnect deletes what it added,
 * and the AI reads purchases only while "Let the AI read your purchase
 * details" is on in Settings (apps/api/src/lib/settings.ts). Since #65 the
 * onboarding bank screen asks for that setting as an active choice, the way
 * Settings' calendar connect asks for `aiUsesCalendar` (calendar-ai.ts).
 * Voice: docs/DESIGN.md. Hackathon demo wording, not reviewed by a lawyer.
 */
export const bankConsent = {
	/** Settings' connect button (BankSheet): connect, with the AI reading purchases. Onboarding uses `onboardingConnectButton`. */
	connectButton: "Connect and let Moosa learn from it",
	/** The onboarding bank screen's main button: connect, with the AI reading purchases. */
	onboardingConnectButton: "Connect",
	/** The quieter button under it: connect, with the AI switch off. */
	connectPlainButton: "Connect without AI",
	connectCardBody:
		"Moosa reads your purchases from about the last 3 months, then new ones a few times a day. It can't move money.",
	/** "Before you go" screen, shown after picking a bank. */
	beforeTitle: "Before you go",
	beforeWhy:
		"Your real purchases let Moosa build your score from your days, not a guess. You'll log in on your bank's own page.",
	/** Onboarding's "Before you go": the link that opens beforeWhy, the rows and the footnote in a pop-up, and that pop-up's title. */
	detailsLink: "What Moosa reads",
	rows: [
		{
			title: "What Moosa keeps",
			body: "Your purchases and money in: when, how much, and the shop or person. Moves between your own accounts and your full account number are left out.",
		},
		{
			title: "What Moosa can't do",
			body: "Move money, make payments, or see your bank password.",
		},
		{
			title: "Where it goes",
			body: "Your purchases are stored on Moosa's server. An AI (Mistral) reads them to find your habits. You can turn this off in Settings.",
		},
		{
			title: "You're in control",
			body: "Removing the connection deletes the purchases it brought in.",
		},
	],
	/** Small print under the rows. */
	footnote:
		"Enable Banking, a licensed provider, links Moosa to your bank and shows its own terms first. Access lasts up to 90 days, then stops until you connect again.",
	continueLabel: (bank: string) => `Continue to ${bank}`,
	/** Under the rows when the picked bank is a test bank (Moosa's own, or a sandbox one). */
	testBankNote:
		"This is a test bank. There's no login, its purchases are made up, and nothing from a real bank is read.",
	/** Back from the bank, while /complete runs and the first purchases come in. */
	connecting: "Bringing in your purchases. This takes a few seconds.",
	/** Back on the step after the user cancelled at the bank. */
	cancelled:
		"No problem, nothing was connected. You could try again, or import a file instead.",
	/** Back on the step after the login or the first download didn't work. */
	failed:
		"Connecting didn't work this time. You could try again, or import a file instead.",
} as const;

/** "Where it goes" after "Connect without AI": only nudges use the AI (see settings-copy.ts aiSwitchNote). */
export const WHERE_IT_GOES_NO_AI =
	"Your purchases are stored on Moosa's server. Only nudges use the AI, with your day's spending and usual spending categories, never shop names. You can turn this on in Settings.";

/** The setting a bank button saves before the bank list opens. */
export function bankAiSetting(ai: boolean): { aiUsesPurchaseDetails: boolean } {
	return { aiUsesPurchaseDetails: ai };
}

/**
 * The "Before you go" rows for the choice made. With the AI on (or no
 * choice on record) the approved wording, word for word.
 */
export function beforeRows(
	ai: boolean | null,
): ReadonlyArray<{ title: string; body: string }> {
	if (ai !== false) return bankConsent.rows;
	return bankConsent.rows.map((row) =>
		row.title === "Where it goes" ? { ...row, body: WHERE_IT_GOES_NO_AI } : row,
	);
}
