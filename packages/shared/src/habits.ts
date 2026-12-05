import { z } from "zod";
import { idSchema } from "./common";

/**
 * Habits the AI noticed in the imported history (#46). The user confirms
 * each one or says it isn't right; confirmed ones are known from day one,
 * rejected ones are never used.
 */

export const NOTICED_HABIT_LIMITS = {
	maxItems: 4,
	refreshItems: 2,
	textChars: 120,
	evidenceChars: 80,
} as const;

export const noticedHabitKindSchema = z.enum([
	"weekday",
	"category",
	"merchant",
	"recurring",
	"payday",
	"weekend",
	"other",
]);
export type NoticedHabitKind = z.infer<typeof noticedHabitKindSchema>;

export const noticedHabitAnswerSchema = z.enum(["yes", "no"]);
export type NoticedHabitAnswer = z.infer<typeof noticedHabitAnswerSchema>;

export const noticedHabitSchema = z.object({
	id: idSchema,
	kind: noticedHabitKindSchema,
	/** Second person, e.g. "Sundays are your biggest food delivery day." */
	text: z.string().max(NOTICED_HABIT_LIMITS.textChars),
	/** From the data, e.g. "9 of the last 12 Sundays". */
	evidence: z.string().max(NOTICED_HABIT_LIMITS.evidenceChars),
	answer: noticedHabitAnswerSchema.nullable(),
});
export type NoticedHabit = z.infer<typeof noticedHabitSchema>;

/** POST /api/habits/noticed[?refresh=true] → 200, 0–4 items. */
export const noticedHabitsQuerySchema = z.object({
	refresh: z
		.enum(["true", "false", "1", "0"])
		.optional()
		.transform((v) => v === "true" || v === "1"),
});

export const noticedHabitsResponseSchema = z.object({
	items: z.array(noticedHabitSchema).max(NOTICED_HABIT_LIMITS.maxItems),
});
export type NoticedHabitsResponse = z.infer<typeof noticedHabitsResponseSchema>;

/** PUT /api/habits/noticed/:id. */
export const noticedHabitUpdateSchema = z.object({
	answer: noticedHabitAnswerSchema,
});
export type NoticedHabitUpdate = z.infer<typeof noticedHabitUpdateSchema>;

export const noticedHabitResponseSchema = z.object({
	item: noticedHabitSchema,
});
export type NoticedHabitResponse = z.infer<typeof noticedHabitResponseSchema>;
