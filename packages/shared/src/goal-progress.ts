import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";

// #240: where each goal stands, for the Goals tab. The server works out every
// number; the phone only draws them.

/** A purchase that moved a goal this period (the biggest first). */
export const goalMoverSchema = z.object({
	id: idSchema,
	name: z.string(),
	/** A known shop's logo (GET /api/logo/:slug); null: initials. */
	logo: z.string().nullable(),
	initials: z.string(),
	category: z.string().nullable(),
	money: moneySchema,
	at: z.string(),
	/** "avoid" or "prefer" on a swap goal; absent on a limit. */
	side: z.enum(["avoid", "prefer"]).optional(),
});

export const goalPeriodSchema = z.object({
	start: dateSchema,
	end: dateSchema,
	spent: moneySchema,
});

export const goalStateSchema = z.enum([
	"on_track",
	"close",
	"over",
	"behind",
	"learning",
]);

export type GoalState = z.infer<typeof goalStateSchema>;

const limitProgress = z.object({
	type: z.literal("limit"),
	id: idSchema,
	state: goalStateSchema,
	period: goalPeriodSchema,
	/** Today's place in the period, 0 (first day) to days − 1. */
	todayIndex: z.number().int().min(0),
	days: z.number().int().min(1),
	cap: moneySchema,
	/** What is usual per period, from the last four full periods; null while learning. */
	usual: moneySchema.nullable(),
	movers: z.array(goalMoverSchema).max(3),
	/** The last four full periods, oldest first; the current one is `period`. */
	trend: z.array(goalPeriodSchema).max(4),
});

const swapProgress = z.object({
	type: z.literal("swap"),
	id: idSchema,
	state: goalStateSchema,
	period: goalPeriodSchema,
	todayIndex: z.number().int().min(0),
	days: z.number().int().min(1),
	avoided: z.number().int().min(0),
	preferred: z.number().int().min(0),
	movers: z.array(goalMoverSchema).max(3),
});

const saveProgress = z.object({
	type: z.literal("save_toward"),
	id: idSchema,
	state: goalStateSchema,
	/** Null when Moosa can't see savings (no bank data yet). */
	saved: moneySchema.nullable(),
	target: moneySchema,
	by: dateSchema,
	/** What a week needs from now on to reach the target by the date. */
	perWeek: moneySchema,
	/** What safe to spend already sets aside for this goal each day. */
	perDay: moneySchema,
});

export const goalProgressSchema = z.discriminatedUnion("type", [
	limitProgress,
	swapProgress,
	saveProgress,
]);

export type GoalProgress = z.infer<typeof goalProgressSchema>;
export type GoalMover = z.infer<typeof goalMoverSchema>;
