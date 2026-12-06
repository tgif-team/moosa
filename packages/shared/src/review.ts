import { z } from "zod";
import { dateSchema } from "./common";
import { contextSnapshotSchema } from "./context";
import {
	ASK_ABOUT_MAX,
	askAboutSchema,
	purchaseContextKindSchema,
	purchaseContextSchema,
} from "./purchase-context";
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

/** #145: an automatic purchase-context kind and why. */
export const autoContextSchema = z.object({
	kind: z.literal("rough_day"),
	by: z.literal("ai"),
	source: z.enum(["model", "fallback"]),
	reason: z.string().min(1),
});

export type AutoContext = z.infer<typeof autoContextSchema>;

/** One purchase of the reviewed day, with the context it happened in. */
export const timelineItemSchema = transactionSchema.extend({
	context: contextSnapshotSchema,
	/** Rent, bills, subscriptions: left out of flexible spending. */
	fixedCost: z.boolean(),
	/**
	 * #102: the saved answer to "What was going on?", for a tag on
	 * Purchases. The kind; null when only a note was saved; absent when the
	 * purchase has no answer.
	 */
	contextKind: purchaseContextKindSchema.nullable().optional(),
	/**
	 * #145: Moosa counted this purchase as "Rough day" on its own because
	 * the day was demanding for this user (docs/SCORE.md "Hard-day
	 * purchases"). Present only while the user has not picked a kind (their
	 * answer always wins). `reason` is the day-load line for the row;
	 * `source` is "fallback" when the rule estimate decided (no model).
	 */
	autoContext: autoContextSchema.optional(),
});

export type TimelineItem = z.infer<typeof timelineItemSchema>;

/**
 * #102: the day's ask set is its (at most 3) costliest penalised purchases,
 * ranked before any answer. `askTotal` is its size, `askLeft` how many in
 * it are still unanswered (always `askAbout.length`); both 0 once the day
 * can no longer be asked about (learning, or the day after has passed).
 */
const askCountShape = {
	askLeft: z.number().int().min(0).max(ASK_ABOUT_MAX),
	askTotal: z.number().int().min(0).max(ASK_ABOUT_MAX),
};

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
		...askCountShape,
		/** How many of the day's purchases were answered after it settled (they never moved its score). */
		lateAnswers: z.number().int().min(0).optional(),
	}),
);

export type TodayResponse = z.infer<typeof todayResponseSchema>;

/**
 * #102: PUT and DELETE /api/transactions/:id/context. `context` is the
 * saved answer (null after a delete or when nothing was left), plus the
 * day the purchase belongs to, worked out at once from stored data (no
 * calendar refresh, no new AI goal matching, no insight). The next
 * `GET /api/review` for that day gives the same score, except when it
 * first decides something new (an AI goal match still undecided, a
 * calendar refresh, a purchase that arrived meanwhile).
 */
export const purchaseContextResponseSchema = z.object({
	context: purchaseContextSchema.nullable(),
	date: dateSchema,
	/** Null while learning. */
	score: z.number().int().min(0).max(100).nullable(),
	tier: scoreTierSchema.nullable(),
	provisional: z.boolean(),
	askAbout: z.array(askAboutSchema).max(ASK_ABOUT_MAX),
	...askCountShape,
});

export type PurchaseContextResponse = z.infer<
	typeof purchaseContextResponseSchema
>;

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

export const TODAY_RANGE_DAYS = 28;
export const TODAY_FULL_DAYS = 7;

export const reviewTodayQuerySchema = z.object({ date: dateSchema });

export const reviewTodayResponseSchema = z.object({
	date: dateSchema,
	range: z.array(reviewRangeItemSchema).length(TODAY_RANGE_DAYS),
	days: z.array(todayResponseSchema).length(TODAY_FULL_DAYS),
});

export type ReviewTodayResponse = z.infer<typeof reviewTodayResponseSchema>;
