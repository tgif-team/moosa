import { z } from "zod";
import { dateSchema, idSchema } from "./common";

export const scoreContributorSchema = z.object({
	points: z.number().int(),
	label: z.string().min(1),
	transactionId: idSchema.nullable(),
});

export const dailyScoreSchema = z.object({
	date: dateSchema,
	score: z.number().int().min(0).max(100),
	contributors: z.array(scoreContributorSchema),
	insight: z.string().min(1),
});

export type ScoreContributor = z.infer<typeof scoreContributorSchema>;
export type DailyScore = z.infer<typeof dailyScoreSchema>;
