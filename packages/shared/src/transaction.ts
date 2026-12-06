import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";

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
