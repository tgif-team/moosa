import { z } from "zod";
import { dateSchema } from "./common";
import { contextSnapshotSchema } from "./context";
import { ASK_ABOUT_MAX, askAboutSchema } from "./purchase-context";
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
		/**
		 * #65: true while the score can still move ("for now"): some purchases
		 * that pulled the day down are unanswered and the day after it has not
		 * fully passed yet.
		 */
		provisional: z.boolean(),
		/** #65: the costliest unanswered purchases, at most 3; empty once settled. */
		askAbout: z.array(askAboutSchema).max(ASK_ABOUT_MAX),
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
