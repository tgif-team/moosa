import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";
import { createGoalSchema, goalSchema } from "./goal";
import { categoryLabel, transactionSchema } from "./transaction";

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
		// #239: life ↔ money situations read from the calendar and workouts.
		"late_day",
		"before_deadline",
		"after_workout",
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

/**
 * One case day of the situation (#204): the `of` days behind "5 of your last
 * 6", each with whether the spending happened on it. A deadline and its eve
 * are one occasion; it is dated by its evidence day when it happened, else by
 * the deadline itself.
 */
export const patternOccasionSchema = z.object({
	date: dateSchema,
	happened: z.boolean(),
});

export type PatternOccasion = z.infer<typeof patternOccasionSchema>;

/**
 * "not_me" (#239): the user says the pattern is not true about them. It hides
 * that one pattern for good; unlike "fine" it sets nothing aside and changes
 * no score.
 */
export const patternVerdictSchema = z.enum([
	"none",
	"yes",
	"tweak",
	"fine",
	"not_me",
]);

export type PatternVerdict = z.infer<typeof patternVerdictSchema>;

/**
 * A better option for next time (#145): a place from the hand-made list of
 * places near campus, or a general idea when no listed place fits. Never a
 * place that is not on the list.
 */
export const patternOptionSchema = z.object({
	/** One sentence, starting "You could". */
	line: z.string().min(1),
	source: z.enum(["places_list", "idea"]),
	/** Where the option comes from, said plainly. */
	sourceNote: z.string().min(1),
});

export type PatternOption = z.infer<typeof patternOptionSchema>;

/**
 * Convenience spending that the day explains (#145): food on training days, or
 * on hard days of the same kind again and again. Never a fault: the words give
 * credit first and offer a plan. Absent on the other patterns.
 */
export const patternCareSchema = z.object({
	kind: z.enum(["training_day", "hard_day"]),
	/** The one question under the pattern, e.g. "Want a plan for those days?" */
	question: z.string().min(1),
	option: patternOptionSchema,
});

export type PatternCare = z.infer<typeof patternCareSchema>;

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
	/**
	 * Every one of the `of` occasions, oldest first (#204), so the app can show
	 * which one was skipped. Absent from patterns stored before it and on a
	 * pattern no longer detected: the app then fills the count from the left.
	 */
	occasions: z.array(patternOccasionSchema).optional(),
	/** One or two sentences, from the numbers only. */
	sentence: z.string().min(1),
	verdict: patternVerdictSchema,
	/**
	 * The goal that already looks after this spending (a Limit on it, or a Swap
	 * away from it), matched the way the score matches goal words; null when
	 * none does. The app shows that goal instead of asking.
	 */
	coveredByGoalId: idSchema.nullable(),
	/** Set on training-day and hard-day convenience patterns (#145). */
	care: patternCareSchema.nullish(),
	/**
	 * The connections this pattern was found with (#239), besides the
	 * purchases every pattern reads: "calendar" when the situation comes from
	 * calendar events, "workouts" when it comes from training days.
	 */
	uses: z.array(z.enum(["calendar", "workouts"])).default([]),
	/**
	 * #272: the shop when one shop makes nearly all of it ("Burger King"),
	 * how many occasions in a row it happened up to the latest one, and when
	 * it is due again (weekday patterns with a usual time only).
	 */
	shop: z.string().min(1).nullish(),
	streak: z.number().int().min(0).optional(),
	window: z
		.object({
			weekday: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]),
			time: z.string().regex(/^\d{2}:\d{2}$/),
		})
		.nullish(),
	/**
	 * #272: when the nudge before it fires on `window.weekday`, local
	 * "HH:MM"; null when it never nudges (no goal it works against, or quiet
	 * hours).
	 */
	nudgeAt: z
		.string()
		.regex(/^\d{2}:\d{2}$/)
		.nullish(),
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
 * `POST /api/patterns/:id/verdict`: "fine" sets the category aside,
 * "not_me" hides only this pattern (#239), "none" takes the answer back. Yes and Tweak are saved with their goal
 * (`POST /api/patterns/:id/goal`), so no answer waits for a goal that never
 * came.
 */
export const patternVerdictInputSchema = z.object({
	verdict: z.enum(["none", "fine", "not_me"]),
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

function situationWords(situation: PatternSituation): string {
	if (situation.kind === "time_of_day" && situation.timeOfDay)
		return situation.timeOfDay === "night"
			? "at night"
			: `in the ${situation.timeOfDay}`;
	if (situation.kind === "after_workout") return "after a workout";
	return `on ${situation.label}`;
}

/** "Fast food on long Tuesdays": the spending, then when it keeps happening. */
export function patternTitle(
	p: Pick<Pattern, "situation" | "category">,
): string {
	return `${categoryLabel(p.category)} ${situationWords(p.situation)}`;
}
