import {
	type CreateManualPurchase,
	MANUAL_PURCHASE_MAX,
	MANUAL_PURCHASE_WHAT_MAX,
	type PurchaseContextKind,
} from "@moosa/shared";
import { splitMoney } from "./display";

/**
 * The "+" sheet (#236): one place to add anything. Its words and the pure
 * parts of adding a purchase by hand. Voice: docs/DESIGN.md (calm, no guilt
 * words, no middle dots).
 */

export const addCopy = {
	title: "Add",
	purchase: "A purchase",
	purchaseDetail: "Cash, or one your bank missed",
	event: "An event",
	eventDetail: "One your calendar missed, or one you're planning",
	day: "How your day is going",
	dayDetail: "A quick check-in, just for context",
	dayDetailSaved: (feel: string) => `Today feels ${feel}. Tap to change`,
	moosa: "Anything else",
	moosaDetail: "Tell Moosa in your own words",
	back: "Back",
	amountLabel: "How much (Ft)",
	amountPlaceholder: "0",
	whatLabel: "What or where",
	whatPlaceholder: "e.g. Lunch at the canteen",
	whenLabel: "When",
	kindLabel: "What was it? (optional)",
	save: "Add purchase",
	saveFailed: "That didn't save. Check your connection and try again.",
	dayTitle: "How's today going?",
	dayWhy: "Just for context. It never changes your score.",
	dayScale: "How today feels",
	dayNoteLabel: "A line for yourself (optional)",
	dayNotePlaceholder: "A deadline, a long dinner, anything",
	dayNotePrivacy: "Kept with your check-in. Never sent to the AI.",
	daySave: "Save",
	daySaved: "Saved",
	daySaveFailed: "Couldn't save that. Check your connection and tap again.",
	dayLoadFailed:
		"Couldn't load today's check-in. Check your connection and try again.",
} as const;

export const amountErrors = {
	empty: "Add how much it was.",
	tooMuch: `That's more than ${splitMoney({ amount: String(MANUAL_PURCHASE_MAX), currency: "HUF" }).value} Ft. Check the amount?`,
} as const;

export const whatErrors = {
	empty: "Add a few words, like where it was.",
	tooLong: `Keep it under ${MANUAL_PURCHASE_WHAT_MAX} characters.`,
} as const;

export const WHEN_OPTIONS = ["Now", "Earlier today", "Yesterday"] as const;
export type When = (typeof WHEN_OPTIONS)[number];

/**
 * When a purchase happened, from the pill picked. "Earlier today" and
 * "Yesterday" have no real time, so they are stored at 12:00 on the phone's
 * day and marked date-only (the score then doesn't read a time of day into
 * them). "Earlier today" before noon is now.
 */
export function occurredAtFor(
	when: When,
	now: Date,
): { occurredAt: string; dateOnly: boolean } {
	if (when === "Now") return { occurredAt: now.toISOString(), dateOnly: false };
	const noon = new Date(now);
	noon.setHours(12, 0, 0, 0);
	if (when === "Yesterday") noon.setDate(noon.getDate() - 1);
	const at = noon.getTime() > now.getTime() ? now : noon;
	return { occurredAt: at.toISOString(), dateOnly: true };
}

/** Only the digits of what was typed or pasted ("4 200 Ft" is "4200"). */
export function amountDigits(text: string): string {
	return text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
}

/** The digits as the field shows them: "4200" reads "4 200". */
export function amountShown(digits: string): string {
	return digits ? splitMoney({ amount: digits, currency: "HUF" }).value : "";
}

export function amountError(digits: string): string | null {
	const n = Number(digits || "0");
	if (n <= 0) return amountErrors.empty;
	if (n > MANUAL_PURCHASE_MAX) return amountErrors.tooMuch;
	return null;
}

export function whatError(what: string): string | null {
	const words = what.trim();
	if (!words) return whatErrors.empty;
	if (words.length > MANUAL_PURCHASE_WHAT_MAX) return whatErrors.tooLong;
	return null;
}

export type PurchaseDraft = {
	digits: string;
	what: string;
	when: When;
	kind: PurchaseContextKind | null;
};

/** The request body for a draft, or null while something needs fixing. */
export function purchaseBody(
	draft: PurchaseDraft,
	now: Date,
): CreateManualPurchase | null {
	if (amountError(draft.digits) || whatError(draft.what)) return null;
	return {
		amount: draft.digits,
		currency: "HUF",
		what: draft.what.trim(),
		...occurredAtFor(draft.when, now),
		...(draft.kind ? { kind: draft.kind } : {}),
	};
}
