import { z } from "zod";
import { dateSchema, idSchema } from "./common";
import { contributorKeySchema } from "./score";

/**
 * What would have helped one part of a day's score (#266), worked out by
 * the score engine itself: the day scored again without one purchase. The
 * numbers are exact; the sentence is a code template, never the AI's.
 */
export const breakdownHelpSchema = z.object({
	transactionId: idSchema,
	/** "If KFC at 22:40 had waited, the day would be 78." */
	text: z.string().min(1),
	/** The day's score without it. */
	dayScore: z.number().int().min(0).max(100),
	/** How many points the day gains. */
	gain: z.number().int().min(1),
	/** This part's value without it. */
	partValue: z.number().int().min(0).max(100).nullable(),
});
export type BreakdownHelp = z.infer<typeof breakdownHelpSchema>;

export const breakdownResponseSchema = z.object({
	date: dateSchema,
	/** One entry per counted part; a part with nothing to gain has `help: null`. */
	parts: z.array(
		z.object({
			key: contributorKeySchema,
			help: breakdownHelpSchema.nullable(),
		}),
	),
});
export type BreakdownResponse = z.infer<typeof breakdownResponseSchema>;

export const breakdownQuerySchema = z.object({ date: dateSchema });
