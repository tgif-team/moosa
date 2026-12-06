import { z } from "zod";
import { currencySchema, dateSchema, dateTimeSchema, idSchema } from "./common";

// Trips and buckets (#269): a few days away, what they could cost, what that
// does to the month, and a bucket to save toward them. Moosa never moves
// money (PRD §5): the bucket is a count Moosa keeps, not an account.

/** Longest trip Moosa plans, in days. */
export const TRIP_DAYS_MAX = 21;
export const TRIP_TITLE_MAX = 60;
/** Biggest single line or put-aside, in whole units. */
export const TRIP_AMOUNT_MAX = 10_000_000;

export const tripKindSchema = z.enum([
	"ski",
	"city",
	"beach",
	"festival",
	"other",
]);
export type TripKind = z.infer<typeof tripKindSchema>;

export const tripLineKeySchema = z.enum([
	"travel",
	"stay",
	"food",
	"pass",
	"ticket",
	"extras",
]);
export type TripLineKey = z.infer<typeof tripLineKeySchema>;

/** One line of the forecast. Amounts are whole units of the trip's currency. */
export const tripLineSchema = z.object({
	key: tripLineKeySchema,
	label: z.string(),
	amount: z.number().int().min(0),
	/** How Moosa got it ("2 nights × 16 000 Ft", "Your usual day × 1.5"); null once you set it. */
	basis: z.string().nullable(),
	edited: z.boolean(),
});
export type TripLine = z.infer<typeof tripLineSchema>;

/** "ahead": before the first day; "on": during it; "after": once it ended. */
export const tripPhaseSchema = z.enum(["ahead", "on", "after"]);
export type TripPhase = z.infer<typeof tripPhaseSchema>;

export const tripBucketSchema = z.object({
	goalId: idSchema,
	/** The forecast when the bucket started, or as edited since. */
	target: z.number().int().min(0),
	/** Counted so far: put aside by you, plus savings moves Moosa saw for it. */
	putAside: z.number().int(),
	/** What a day still needs to reach the target by the first day; 0 when reached. */
	perDay: z.number().int().min(0),
	/** Put aside at least what the days so far asked for. */
	onTrack: z.boolean(),
});
export type TripBucket = z.infer<typeof tripBucketSchema>;

/** The card on Your days and Today. */
export const tripSummarySchema = z.object({
	id: idSchema,
	title: z.string(),
	kind: tripKindSchema,
	from: dateSchema,
	to: dateSchema,
	days: z.number().int().min(1),
	nights: z.number().int().min(0),
	currency: currencySchema,
	phase: tripPhaseSchema,
	/** Days until the first day; 0 on and after it. */
	daysAway: z.number().int().min(0),
	forecast: z.number().int().min(0),
	/** Spent on the trip so far (matched purchases). */
	spent: z.number().int().min(0),
	bucket: tripBucketSchema.nullable(),
});
export type TripSummary = z.infer<typeof tripSummarySchema>;

export const tripsResponseSchema = z.object({
	/** Upcoming and ongoing first (soonest first), then the last ended ones. */
	trips: z.array(tripSummarySchema),
});
export type TripsResponse = z.infer<typeof tripsResponseSchema>;

/** A saving goal and whether the trip leaves room for it. */
export const tripGoalEffectSchema = z.object({
	id: idSchema,
	words: z.string(),
	onTrack: z.boolean(),
});

/** What the trip does to the month (#270's safe to spend per day). */
export const tripMonthSchema = z.object({
	/** Safe to spend per day without the trip's bucket. */
	before: z.number().int(),
	/** With the bucket set aside: what is left per day until `until`. */
	after: z.number().int(),
	until: dateTimeSchema,
	untilPayday: z.boolean(),
	goals: z.array(tripGoalEffectSchema),
});
export type TripMonth = z.infer<typeof tripMonthSchema>;

export const tripPurchaseSchema = z.object({
	id: idSchema,
	title: z.string(),
	amount: z.number().int().min(0),
	occurredAt: dateTimeSchema,
	line: tripLineKeySchema,
	/** True when Moosa put it in by its date; false when you said so. */
	auto: z.boolean(),
});
export type TripPurchase = z.infer<typeof tripPurchaseSchema>;

/** Forecast against actual, per line, once the trip ended (or while on it). */
export const tripActualSchema = z.object({
	key: tripLineKeySchema,
	label: z.string(),
	forecast: z.number().int().min(0),
	actual: z.number().int().min(0),
});
export type TripActual = z.infer<typeof tripActualSchema>;

export const tripSchema = tripSummarySchema.extend({
	lines: z.array(tripLineSchema),
	/** Null without a live balance (#270). */
	month: tripMonthSchema.nullable(),
	/** "Put aside X a day until …?": null once a bucket exists or the trip began. */
	bucketOffer: z.object({ perDay: z.number().int().min(1) }).nullable(),
	/** Purchases counted on the trip. */
	purchases: z.array(tripPurchaseSchema),
	/** Bookings before the trip Moosa thinks belong to it: "Part of Skiing?". */
	asks: z.array(tripPurchaseSchema),
	/** Per line, while on the trip and after it. */
	actual: z.array(tripActualSchema).nullable(),
	/** After: one line on what Moosa learned for next time. */
	learned: z.string().nullable(),
});
export type Trip = z.infer<typeof tripSchema>;

const withinDays = (from: string, to: string) => {
	const span =
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
		86_400_000;
	return span >= 0 && span < TRIP_DAYS_MAX;
};

export const createTripSchema = z
	.object({
		title: z.string().trim().min(1).max(TRIP_TITLE_MAX),
		from: dateSchema,
		to: dateSchema,
	})
	.strict()
	.refine((t) => withinDays(t.from, t.to), {
		message: `A trip runs 1 to ${TRIP_DAYS_MAX} days, ending on or after its first day.`,
		path: ["to"],
	});
export type CreateTrip = z.infer<typeof createTripSchema>;

export const setTripLineSchema = z
	.object({ amount: z.number().int().min(0).max(TRIP_AMOUNT_MAX) })
	.strict();
export type SetTripLine = z.infer<typeof setTripLineSchema>;

export const tripAsideSchema = z
	.object({ amount: z.number().int().min(1).max(TRIP_AMOUNT_MAX) })
	.strict();
export type TripAside = z.infer<typeof tripAsideSchema>;

export const tripMatchSchema = z
	.object({ transactionId: idSchema, answer: z.enum(["in", "out"]) })
	.strict();
export type TripMatch = z.infer<typeof tripMatchSchema>;
