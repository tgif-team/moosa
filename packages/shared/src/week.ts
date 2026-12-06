import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";
import { scoreTierSchema } from "./score";

// The weekly check-in: what GET /api/review/week returns. The numbers come
// from the daily reviews of Monday to Sunday; the sentences are worded on top.

/** The usual a week is compared with: the 21 days before it. */
export const WEEK_TREND_DAYS = 21;
/** Fewer scored days than this in those 21 and there is no usual. */
export const WEEK_TREND_MIN_DAYS = 7;
/** A week within this many points of its usual is level. */
export const WEEK_LEVEL_BAND = 3;

export const weekQuerySchema = z.object({
	/** The Monday the week starts on. */
	start: dateSchema,
});

export const weekOutcomeSchema = z.enum(["held", "slipped", "no_data"]);

export type WeekOutcome = z.infer<typeof weekOutcomeSchema>;

const goalBase = {
	goalId: idSchema,
	label: z.string().min(1),
	outcome: weekOutcomeSchema,
};

export const weekGoalSchema = z.discriminatedUnion("kind", [
	z.object({
		...goalBase,
		kind: z.literal("limit_week"),
		subject: z.string().min(1),
		cap: moneySchema,
		spent: moneySchema,
		/** How far past the cap; "0" when not over. */
		over: moneySchema,
	}),
	z.object({
		...goalBase,
		kind: z.literal("limit_month"),
		subject: z.string().min(1),
		cap: moneySchema,
		spent: moneySchema,
		evenPace: moneySchema,
	}),
	z.object({
		...goalBase,
		kind: z.literal("limit_day"),
		subject: z.string().min(1),
		cap: moneySchema,
		daysHeld: z.number().int().min(0),
		daysCounted: z.number().int().min(0),
	}),
	z.object({
		...goalBase,
		kind: z.literal("swap"),
		avoid: z.string().min(1),
		prefer: z.string().min(1),
		avoidCount: z.number().int().min(0),
		preferCount: z.number().int().min(0),
	}),
	z.object({
		...goalBase,
		kind: z.literal("save_toward"),
		target: moneySchema,
		by: dateSchema,
		every: z.enum(["week", "month"]).optional(),
	}),
]);

export type WeekGoal = z.infer<typeof weekGoalSchema>;

export const weekTrendSchema = z.object({
	/** Mean score of the scored days in the 21 days before the week. */
	previousAverage: z.number().int().min(0).max(100),
	delta: z.number().int(),
	direction: z.enum(["up", "down", "level"]),
});

export type WeekTrend = z.infer<typeof weekTrendSchema>;

export const weekSummarySchema = z.object({
	start: dateSchema,
	end: dateSchema,
	/** The last day counted: the earlier of `end` and today. */
	through: dateSchema,
	complete: z.boolean(),
	/** Mean of the scored days; null when none is scored. */
	average: z.number().int().min(0).max(100).nullable(),
	scoredDays: z.number().int().min(0).max(7),
	trend: weekTrendSchema.nullable(),
	bestDay: z
		.object({
			date: dateSchema,
			score: z.number().int(),
			tier: scoreTierSchema,
		})
		.nullable(),
	goals: z.array(weekGoalSchema),
	sentences: z.object({
		text: z.string().min(1),
		source: z.enum(["rules", "llm"]),
	}),
});

export type WeekSummary = z.infer<typeof weekSummarySchema>;
