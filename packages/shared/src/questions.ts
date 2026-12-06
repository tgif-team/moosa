import { z } from "zod";
import { moneySchema } from "./common";
import { createGoalSchema } from "./goal";

export const moneyQuestionSchema = z.object({
	id: z.string(),
	title: z.string(),
	names: z.array(z.string()).max(4),
	count: z.number().int().min(1),
	total: moneySchema,
	question: z.string(),
	offer: createGoalSchema.nullable(),
	offerLabel: z.string().nullable(),
});

export type MoneyQuestion = z.infer<typeof moneyQuestionSchema>;

export const questionAnswerSchema = z
	.object({ answer: z.enum(["accept", "fine", "later"]) })
	.strict();

export type QuestionAnswer = z.infer<typeof questionAnswerSchema>;
