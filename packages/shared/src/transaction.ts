import { z } from "zod";
import {
	currencySchema,
	dateSchema,
	dateTimeSchema,
	decimalSchema,
	idSchema,
	moneySchema,
} from "./common";
import { purchaseContextKindSchema } from "./purchase-context";

export const CATEGORY_PRESETS = [
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"coffee",
	"bars",
	"transport",
	"shopping",
	"entertainment",
	"fitness",
	"health",
	"other",
] as const;

export type Category = (typeof CATEGORY_PRESETS)[number] | (string & {});

/** How each category key reads to people: "fast_food" is "Fast food". */
export const CATEGORY_LABELS: Readonly<Record<string, string>> = {
	fast_food: "Fast food",
	delivery: "Food delivery",
	restaurant: "Eating out",
	groceries: "Groceries",
	coffee: "Coffee",
	bars: "Bars",
	transport: "Transport",
	shopping: "Shopping",
	entertainment: "Entertainment",
	fitness: "Fitness",
	health: "Health",
	saved: "Saved / invested",
	dont_remember: "Don't remember",
	canteen: "Canteen",
	subscription: "Subscriptions",
	rent: "Rent",
	utilities: "Utilities",
	phone: "Phone",
	insurance: "Insurance",
	transfer: "Not spending",
	gift: "Gift",
	other: "Other",
};

/** A sentence's first letter in capitals: "fast food went over…". */
export const sentenceCase = (text: string): string =>
	text.charAt(0).toUpperCase() + text.slice(1);

/** A category key as a label on its own: "Fast food", "Food delivery". */
export function categoryLabel(category: string): string {
	return CATEGORY_LABELS[category] ?? sentenceCase(category.replace(/_/g, " "));
}

/**
 * A category key, or a goal's subject, inside a sentence: "fast_food" is
 * "fast food". Free words ("Wolt", "late snacks") stay as written.
 */
export function categoryWords(subject: string): string {
	const label = CATEGORY_LABELS[subject];
	return label ? label.toLowerCase() : subject.replace(/_/g, " ");
}

/**
 * A goal's subject in words (#237). "other" is the app's catch-all and
 * reads as jargon ("No other", "room for other"), so it is "everyday
 * spending".
 */
export function goalSubjectWords(subject: string): string {
	return subject === "other" ? "everyday spending" : categoryWords(subject);
}

/** Any category key left inside text ("on fast_food") in words ("on fast food"). */
export function readableKeys(text: string): string {
	return text.replace(/\b[a-z0-9]+(?:_[a-z0-9]+)+\b/g, categoryWords);
}

export const categorySchema = z
	.string()
	.trim()
	.toLowerCase()
	.overwrite((s) => s.replace(/\s+/g, "_"))
	.min(1);

export const transactionSourceSchema = z.enum([
	"seed",
	"injected",
	"notification",
	"manual",
	"import",
	"bank",
]);

export const paymentPurposeSchema = z.object({
	category: z.string().nullable(),
	note: z.string().nullable(),
	group: z.object({ id: idSchema, name: z.string() }).nullable(),
});

export type PaymentPurpose = z.infer<typeof paymentPurposeSchema>;

export const transactionSchema = z.object({
	id: idSchema,
	money: moneySchema,
	merchantRaw: z.string().min(1),
	merchantName: z.string().min(1).nullable(),
	category: categorySchema.nullable(),
	occurredAt: dateTimeSchema,
	source: transactionSourceSchema,
	paid: moneySchema.optional(),
	purpose: paymentPurposeSchema.nullable().optional(),
});

export type Transaction = z.infer<typeof transactionSchema>;

export const createTransactionSchema = transactionSchema.omit({ id: true });

export type CreateTransaction = z.infer<typeof createTransactionSchema>;

export const transactionQuerySchema = z.object({ date: dateSchema.optional() });

export const injectNotificationSchema = z.object({
	text: z.string().min(1).max(500),
});

/** A purchase added by hand (#236): at most this much, in whole units. */
export const MANUAL_PURCHASE_MAX = 10_000_000;
/** The words for what it was, as the user typed them. */
export const MANUAL_PURCHASE_WHAT_MAX = 80;
/** How far back a purchase can be added. */
export const MANUAL_PURCHASE_DAYS_BACK = 30;
/** A phone clock a little ahead of the server is still "now". */
export const MANUAL_PURCHASE_SKEW_MS = 2 * 60_000;

/**
 * Why a hand-added purchase's time can't be used, or null when it can: not
 * in the future (beyond a small clock skew), not older than 30 days.
 */
export function manualPurchaseTimeError(
	occurredAt: string,
	now: Date,
): string | null {
	const at = new Date(occurredAt).getTime();
	if (Number.isNaN(at)) return "Send occurredAt as an ISO date and time.";
	if (at > now.getTime() + MANUAL_PURCHASE_SKEW_MS)
		return "A purchase can't be in the future.";
	if (at < now.getTime() - MANUAL_PURCHASE_DAYS_BACK * 86_400_000)
		return `A purchase can be added up to ${MANUAL_PURCHASE_DAYS_BACK} days back.`;
	return null;
}

/**
 * POST /api/transactions: a purchase the bank didn't send (cash, or one it
 * missed), saved with `source: "manual"`. `what` is the user's own words
 * ("Lunch at the canteen"); `dateOnly` says the time is a stand-in (12:00)
 * rather than when it really happened. An optional `kind` answers "What was
 * it?" (#65) in the same step.
 */
export const createManualPurchaseSchema = z
	.object({
		amount: decimalSchema
			.regex(/^\d+(\.\d{1,2})?$/, "Up to two decimal places.")
			.refine((a) => Number(a) > 0, "The amount has to be more than 0.")
			.refine(
				(a) => Number(a) <= MANUAL_PURCHASE_MAX,
				`The amount can be up to ${MANUAL_PURCHASE_MAX}.`,
			),
		currency: currencySchema.default("HUF"),
		what: z.string().trim().min(1).max(MANUAL_PURCHASE_WHAT_MAX),
		occurredAt: dateTimeSchema.superRefine((at, ctx) => {
			const error = manualPurchaseTimeError(at, new Date());
			if (error) ctx.addIssue({ code: "custom", message: error });
		}),
		dateOnly: z.boolean().optional(),
		kind: purchaseContextKindSchema.optional(),
	})
	.strict();

export type CreateManualPurchase = z.input<typeof createManualPurchaseSchema>;
