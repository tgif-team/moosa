import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";

const limit = z.object({
	type: z.literal("limit"),
	originalWords: z.string().min(1),
	subject: z.string().min(1),
	cap: moneySchema,
	period: z.enum(["day", "week", "month"]),
});

const swap = z.object({
	type: z.literal("swap"),
	originalWords: z.string().min(1),
	situation: z.string().min(1),
	avoid: z.string().min(1),
	prefer: z.string().min(1),
});

const saveToward = z.object({
	type: z.literal("save_toward"),
	originalWords: z.string().min(1),
	target: moneySchema,
	by: dateSchema,
	every: z.enum(["week", "month"]).optional(),
	until: dateSchema.optional(),
});

export const createGoalSchema = z.discriminatedUnion("type", [
	limit,
	swap,
	saveToward,
]);

export type CreateGoal = z.infer<typeof createGoalSchema>;

export const goalSchema = z.discriminatedUnion("type", [
	limit.extend({ id: idSchema }),
	swap.extend({ id: idSchema }),
	saveToward.extend({ id: idSchema }),
]);

export type Goal = z.infer<typeof goalSchema>;

export const goalInputSchema = z.object({
	text: z.string().trim().min(1).max(1000),
});

export type GoalInput = z.infer<typeof goalInputSchema>;

export const goalDraftsSchema = z.object({
	goals: z.array(createGoalSchema).min(1).max(3),
});

export type GoalDrafts = z.infer<typeof goalDraftsSchema>;
