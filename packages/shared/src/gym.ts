import { z } from "zod";
import { dateSchema, moneySchema } from "./common";

// The gym (#145, Péter's points 6 and 7). A gym payment only means the user
// might train. Training days come from the user: "Trained today" on Today,
// or a recorded workout. Once a week Moosa asks how the gym went.

/** Who said a workout happened today: the user's tap, or a recorded one. */
export const trainedTodaySchema = z.enum(["user", "recorded"]);

/** GET, PUT and DELETE /api/workouts/today. */
export const workoutTodaySchema = z.object({
	/** A recurring gym payment was found. Only then does Today offer the tap. */
	potentiallyTrains: z.boolean(),
	merchant: z.string().nullable(),
	monthlyCost: moneySchema.nullable(),
	/** null: nothing for today, and nothing is assumed. */
	trained: trainedTodaySchema.nullable(),
});

export type WorkoutToday = z.infer<typeof workoutTodaySchema>;

/** The three answers to "Did you get to the gym this week?" */
export const gymAnswerSchema = z.enum(["few", "once", "none"]);

export type GymAnswer = z.infer<typeof gymAnswerSchema>;

export const GYM_QUESTION = "Did you get to the gym this week?";

export const GYM_ANSWER_LABELS: Record<GymAnswer, string> = {
	few: "A few times",
	once: "Once",
	none: "Not this week",
};

/** The `data.type` of the weekly push; tapping it opens the answer sheet. */
export const GYM_PUSH_TYPE = "gym-week";

export const gymWeekQuerySchema = z.object({
	/** The Monday the asked week starts on; defaults to the latest one. */
	week: dateSchema.optional(),
});

export const gymWeekAnswerSchema = z.object({
	week: dateSchema.optional(),
	answer: gymAnswerSchema,
});

/** GET and PUT /api/gym/week. */
export const gymWeekSchema = z.object({
	/** The Monday the week starts on. */
	week: dateSchema,
	answer: gymAnswerSchema.nullable(),
	potentiallyTrains: z.boolean(),
	/**
	 * The one calm line about the membership's cost, after three "Not this
	 * week" answers in a row. Sent once: only the answer that triggers it
	 * carries it.
	 */
	line: z.string().nullable(),
});

export type GymWeek = z.infer<typeof gymWeekSchema>;

/** POST /api/demo/gym: ask the weekly question now, without waiting for Sunday. */
export const demoGymSchema = z.object({
	/** Wait this long before the push, so the phone can be locked first. */
	inSeconds: z.number().int().min(0).max(30).optional(),
	/** Store two earlier "Not this week" answers, so a third shows the cost line. */
	primeStreak: z.boolean().optional(),
});
