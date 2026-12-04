import { z } from "zod";
import { idSchema, moneySchema } from "./common";

export const purchaseCheckRequestSchema = z.object({
	site: z.string().min(1),
	pageTitle: z.string(),
	items: z
		.array(
			z.object({
				name: z.string().min(1),
				price: moneySchema.nullable(),
			}),
		)
		.min(1),
	total: moneySchema.nullable(),
});

export type PurchaseCheckRequest = z.infer<typeof purchaseCheckRequestSchema>;

export const purchaseCheckResponseSchema = z.object({
	checkId: idSchema,
	alignment: z.enum(["aligned", "neutral", "off_goal"]),
	question: z.string().min(1),
	goalWords: z.string().min(1).nullable(),
});

export type PurchaseCheckResponse = z.infer<typeof purchaseCheckResponseSchema>;

export const reflectionSchema = z.object({
	checkId: idSchema,
	reason: z.string().trim().min(1).max(500),
	decision: z.enum(["continued", "left"]),
});

export type Reflection = z.infer<typeof reflectionSchema>;
