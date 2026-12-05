import { z } from "zod";
import { dateSchema, dateTimeSchema } from "./common";

/**
 * The morning check-in (#66): how a day felt, in the user's own two taps.
 * It is context for the insight only and never moves the score
 * (docs/SCORE.md, "What check-ins do"). The feel and the tags may go to the
 * AI that words the insight; the free sentence never does.
 *
 * A day is a Budapest calendar day, like the review. The card asks about
 * "Yesterday" whatever the hour, so a check-in at 00:30 is about the day
 * that just ended.
 */

/** A five-step scale, lowest first. Words, not faces. */
export const CHECKIN_FEELS = ["rough", "low", "okay", "good", "great"] as const;
export const checkinFeelSchema = z.enum(CHECKIN_FEELS);
export type CheckinFeel = z.infer<typeof checkinFeelSchema>;

export const CHECKIN_FEEL_LABELS: Record<CheckinFeel, string> = {
	rough: "Rough",
	low: "Low",
	okay: "Okay",
	good: "Good",
	great: "Great",
};

/** What else the day was. Each one reads as "a <tag> day". */
export const CHECKIN_TAGS = [
	"tired",
	"stressed",
	"rushed",
	"busy",
	"social",
	"calm",
	"focused",
	"special",
] as const;
export const checkinTagSchema = z.enum(CHECKIN_TAGS);
export type CheckinTag = z.infer<typeof checkinTagSchema>;

export const CHECKIN_TAG_LABELS: Record<CheckinTag, string> = {
	tired: "Tired",
	stressed: "Stressed",
	rushed: "Rushed",
	busy: "Busy",
	social: "Social",
	calm: "Calm",
	focused: "Focused",
	special: "Special",
};

export const CHECKIN_TAGS_MAX = 3;
export const CHECKIN_NOTE_MAX = 280;

/** What the insight may know about the day: never the sentence. */
export type DayFeel = { feel: CheckinFeel; tags: CheckinTag[] };

export const checkinSchema = z.object({
	date: dateSchema,
	feel: checkinFeelSchema,
	tags: z.array(checkinTagSchema).max(CHECKIN_TAGS_MAX),
	note: z.string().nullable(),
	updatedAt: dateTimeSchema,
});
export type Checkin = z.infer<typeof checkinSchema>;

/** GET /api/checkin?date=: the day's check-in, or null before one. */
export type CheckinResponse = { checkin: Checkin | null };

export const checkinQuerySchema = z.object({ date: dateSchema });

/**
 * PUT /api/checkin?date=. The feel is required; tags replace the saved
 * ones (unique, at most three). `note` left out keeps the saved sentence;
 * null or empty clears it.
 */
export const putCheckinSchema = z
	.object({
		feel: checkinFeelSchema,
		tags: z
			.array(checkinTagSchema)
			.max(CHECKIN_TAGS_MAX)
			.refine((t) => new Set(t).size === t.length, "Each tag once.")
			.default([]),
		note: z.string().trim().max(CHECKIN_NOTE_MAX).nullable().optional(),
	})
	.strict();
export type PutCheckin = z.input<typeof putCheckinSchema>;
