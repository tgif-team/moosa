import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";
import { createGoalSchema, goalSchema } from "./goal";
import { transactionSchema } from "./transaction";

/** What kept coming before the spending. */
export const patternSituationSchema = z.object({
	kind: z.enum([
		"long_weekday",
		"weekday",
		"long_day",
		"deadline",
		"gym_day",
		"time_of_day",
		"long_since_food",
	]),
	weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]).nullable(),
	timeOfDay: z.enum(["morning", "afternoon", "evening", "night"]).nullable(),
	/** Plural, for "4 of your last 5 <label>", e.g. "long Tuesdays". */
	label: z.string().min(1),
});

export type PatternSituation = z.infer<typeof patternSituationSchema>;

export const patternEvidenceDaySchema = z.object({
	date: dateSchema,
	/** The purchases that make this day count, oldest first. */
	transactions: z.array(transactionSchema).min(1),
});

export type PatternEvidenceDay = z.infer<typeof patternEvidenceDaySchema>;

export const patternVerdictSchema = z.enum(["none", "yes", "tweak", "fine"]);

export type PatternVerdict = z.infer<typeof patternVerdictSchema>;

export const patternSchema = z.object({
	id: idSchema,
	situation: patternSituationSchema,
	/** The spending category that followed, e.g. "fast_food". */
	category: z.string().min(1),
	/** Support: `matched` of the `of` matching days. */
	matched: z.number().int().min(3),
	of: z.number().int().min(3),
	/** Local "HH:MM"; null when the purchases carry only a date. */
	typicalTime: z.string().nullable(),
	/** Median spend on a day it happened. */
	usualCost: moneySchema,
	weeklyCost: moneySchema,
	/** Newest first. */
	evidence: z.array(patternEvidenceDaySchema),
	/** One or two sentences, from the numbers only. */
	sentence: z.string().min(1),
	verdict: patternVerdictSchema,
	/**
	 * The goal that already looks after this spending (a Limit on it, or a Swap
	 * away from it), matched the way the score matches goal words; null when
	 * none does. The app shows that goal instead of asking.
	 */
	coveredByGoalId: idSchema.nullable(),
});

export type Pattern = z.infer<typeof patternSchema>;

/** `GET /api/patterns`. Dismissed ("fine") patterns are left out. */
export const patternsResponseSchema = z.object({
	patterns: z.array(patternSchema),
	/** True while there is too little history to find anything. */
	learning: z.boolean(),
});

export type PatternsResponse = z.infer<typeof patternsResponseSchema>;

/**
 * `POST /api/patterns/:id/verdict`: "fine" sets the category aside, "none"
 * takes the answer back. Yes and Tweak are saved with their goal
 * (`POST /api/patterns/:id/goal`), so no answer waits for a goal that never
 * came.
 */
export const patternVerdictInputSchema = z.object({
	verdict: z.enum(["none", "fine"]),
});

export type PatternVerdictInput = z.infer<typeof patternVerdictInputSchema>;

export const patternVerdictResponseSchema = z.object({
	pattern: patternSchema,
});

export type PatternVerdictResponse = z.infer<
	typeof patternVerdictResponseSchema
>;

/** `GET /api/patterns/:id/draft`: a Swap goal for the editor. Nothing is saved. */
export const patternDraftResponseSchema = z.object({
	pattern: patternSchema,
	draft: createGoalSchema,
});

export type PatternDraftResponse = z.infer<typeof patternDraftResponseSchema>;

/** `POST /api/patterns/:id/goal`: the goal and the answer, saved together. */
export const patternGoalInputSchema = z.object({
	verdict: z.enum(["yes", "tweak"]),
	goal: createGoalSchema,
});

export type PatternGoalInput = z.infer<typeof patternGoalInputSchema>;

export const patternGoalResponseSchema = z.object({
	pattern: patternSchema,
	goal: goalSchema,
});

export type PatternGoalResponse = z.infer<typeof patternGoalResponseSchema>;
