import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";
import { createGoalSchema } from "./goal";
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
});

export type Pattern = z.infer<typeof patternSchema>;

/** `GET /api/patterns`. Dismissed ("fine") patterns are left out. */
export const patternsResponseSchema = z.object({
	patterns: z.array(patternSchema),
	/** True while there is too little history to find anything. */
	learning: z.boolean(),
});

export type PatternsResponse = z.infer<typeof patternsResponseSchema>;

/** `POST /api/patterns/:id/verdict`. */
export const patternVerdictInputSchema = z.object({
	verdict: z.enum(["yes", "tweak", "fine"]),
});

export type PatternVerdictInput = z.infer<typeof patternVerdictInputSchema>;

export const patternVerdictResponseSchema = z.object({
	pattern: patternSchema,
	/**
	 * A Swap goal to show in the goal editor for "yes" and "tweak"; nothing is
	 * saved until the app posts it to `/api/goals`. Null for "fine".
	 */
	draft: createGoalSchema.nullable(),
});

export type PatternVerdictResponse = z.infer<
	typeof patternVerdictResponseSchema
>;
