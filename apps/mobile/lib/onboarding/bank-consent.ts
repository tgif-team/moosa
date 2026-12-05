/**
 * Wording shown before and around the bank login (#46). Owned by the
 * consent-wording pass; screens import from here and don't hard-code it.
 * Placeholder text until that pass lands.
 */
export const bankConsent = {
	/** Card on the head-start step, under "Connect your bank". */
	connectCardTitle: "Connect your bank",
	connectCardBody:
		"Moosa reads your purchases from the last 3 months, and new ones as they happen. It can't move money.",
	/** "Before you go" screen, shown after picking a bank. */
	beforeTitle: "Before you go",
	beforeWhy: "You'll log in on your bank's own page. Moosa never sees your password.",
	rows: [
		{ title: "What Moosa sees", body: "Your purchases: when, how much and where." },
		{ title: "What Moosa can't do", body: "Move money, pay, or see your password." },
		{ title: "You're in control", body: "Remove the connection any time, and what it brought in goes with it." },
	],
	/** Small print under the rows. */
	footnote:
		"The connection runs through Enable Banking, a licensed provider. It lasts up to 90 days, then your bank asks again.",
	continueLabel: (bank: string) => `Continue to ${bank}`,
} as const;
