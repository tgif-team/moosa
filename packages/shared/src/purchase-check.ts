import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";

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
	roomLine: z.string().min(1).nullable().optional(),
	lastReasons: z
		.array(
			z.object({
				reason: z.string(),
				decision: z.enum(["continued", "left"]),
			}),
		)
		.optional(),
	keptLine: z.string().min(1).nullable().optional(),
});

export type PurchaseCheckResponse = z.infer<typeof purchaseCheckResponseSchema>;

export const reflectionSchema = z
	.object({
		checkId: idSchema,
		reason: z.string().trim().max(500),
		decision: z.enum(["continued", "left"]),
	})
	.superRefine((value, ctx) => {
		if (value.decision === "continued" && value.reason === "") {
			ctx.addIssue({ code: "custom", path: ["reason"], message: "Required" });
		}
	});

export type Reflection = z.infer<typeof reflectionSchema>;

// Additive (issue #15): stored reflections, read back via GET /api/reflections.

export const purchaseCheckParamsSchema = z.object({ id: idSchema });

export const pauseAlignmentSchema = purchaseCheckResponseSchema.shape.alignment;

export type PauseAlignment = z.infer<typeof pauseAlignmentSchema>;

export const storedReflectionSchema = z.object({
	reason: reflectionSchema.shape.reason,
	decision: reflectionSchema.shape.decision,
	createdAt: dateTimeSchema,
});

export type StoredReflection = z.infer<typeof storedReflectionSchema>;

export const pauseHistoryItemSchema = z.object({
	checkId: idSchema,
	site: z.string().min(1),
	pageTitle: z.string(),
	items: purchaseCheckRequestSchema.shape.items,
	total: moneySchema.nullable(),
	category: z.string().min(1),
	alignment: pauseAlignmentSchema,
	question: z.string().min(1),
	goalWords: z.string().min(1).nullable(),
	createdAt: dateTimeSchema,
	reflection: storedReflectionSchema.nullable(),
});

export type PauseHistoryItem = z.infer<typeof pauseHistoryItemSchema>;

export const reflectionsQuerySchema = z.object({
	date: dateSchema.optional(),
	from: dateSchema.optional(),
	to: dateSchema.optional(),
	site: z.string().trim().min(1).max(255).optional(),
	category: z.string().trim().min(1).max(64).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ReflectionsQuery = z.infer<typeof reflectionsQuerySchema>;
