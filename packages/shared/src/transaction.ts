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
	"other",
] as const;

export type Category = (typeof CATEGORY_PRESETS)[number] | (string & {});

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

export const transactionSchema = z.object({
	id: idSchema,
	money: moneySchema,
	merchantRaw: z.string().min(1),
	merchantName: z.string().min(1).nullable(),
	category: categorySchema.nullable(),
	occurredAt: dateTimeSchema,
	source: transactionSourceSchema,
});

export type Transaction = z.infer<typeof transactionSchema>;

export const createTransactionSchema = transactionSchema.omit({ id: true });

export type CreateTransaction = z.infer<typeof createTransactionSchema>;

export const transactionQuerySchema = z.object({ date: dateSchema.optional() });

export const injectNotificationSchema = z.object({
	text: z.string().min(1).max(500),
});
