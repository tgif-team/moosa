import { z } from "zod";
import { dateSchema } from "./common";
import { contextSnapshotSchema } from "./context";
import { dailyReviewSchema, scoreStageSchema, scoreTierSchema } from "./score";
import { transactionSchema } from "./transaction";

// Issue #10: what GET /api/review returns to the Today screen. The daily
// review itself is dailyReviewSchema (score.ts, unchanged); this adds the
// reviewed day's timeline so the screen needs one call.

export const reviewQuerySchema = z.object({
	/** Local day (Europe/Budapest); defaults to yesterday. */
	date: dateSchema.optional(),
});

export const REVIEW_RANGE_MAX_DAYS = 31;

export const reviewRangeQuerySchema = z.object({
	from: dateSchema,
	to: dateSchema,
});

/** One purchase of the reviewed day, with the context it happened in. */
export const timelineItemSchema = transactionSchema.extend({
	context: contextSnapshotSchema,
	/** Rent, bills, subscriptions: left out of flexible spending. */
	fixedCost: z.boolean(),
});

export type TimelineItem = z.infer<typeof timelineItemSchema>;

export const todayResponseSchema = dailyReviewSchema.and(
	z.object({
		/** The reviewed day's transactions, oldest first. */
		timeline: z.array(timelineItemSchema),
	}),
);

export type TodayResponse = z.infer<typeof todayResponseSchema>;

export const reviewRangeItemSchema = z.object({
	date: dateSchema,
	stage: scoreStageSchema,
	/** Null while learning. */
	score: z.number().int().min(0).max(100).nullable(),
	tier: scoreTierSchema.nullable(),
});

export type ReviewRangeItem = z.infer<typeof reviewRangeItemSchema>;

export const reviewRangeResponseSchema = z.object({
	from: dateSchema,
	to: dateSchema,
	days: z.array(reviewRangeItemSchema),
});

export type ReviewRangeResponse = z.infer<typeof reviewRangeResponseSchema>;
