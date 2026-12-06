import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";
import { transactionSchema } from "./transaction";

/**
 * "Your days" (#239): each day's calendar, workouts and purchases side by
 * side, the day-level comparisons that link them, and what every connection
 * gave Moosa. Times are local (Europe/Budapest) minutes after the day's
 * midnight, so the app never converts time zones.
 */

/** One calendar item on a day. Titles are the user's own, shown only to them. */
export const dayEventSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	/** "deadline": due at `startMin`; "all_day": no hours; "class": booked time. */
	kind: z.enum(["class", "deadline", "all_day"]),
	/** Also a deadline (an exam sitting is booked time and a deadline). */
	due: z.boolean(),
	startMin: z.number().int(),
	/** Past 1440 when it runs past midnight. */
	endMin: z.number().int(),
});

export type DayEvent = z.infer<typeof dayEventSchema>;

export const dayWorkoutSchema = z.object({
	/** Null for a "Trained today" tap: it says the day, not the hour. */
	startMin: z.number().int().nullable(),
	endMin: z.number().int().nullable(),
});

export type DayWorkout = z.infer<typeof dayWorkoutSchema>;

export const dayPurchaseSchema = z.object({
	transaction: transactionSchema,
	/** Null when the bank gave only the date. */
	minutes: z.number().int().nullable(),
});

export type DayPurchase = z.infer<typeof dayPurchaseSchema>;

export const daySchema = z.object({
	date: dateSchema,
	events: z.array(dayEventSchema),
	workouts: z.array(dayWorkoutSchema),
	/** Spending only, oldest first; date-only ones last. */
	purchases: z.array(dayPurchaseSchema),
	/** Total spent in the main currency; other currencies are left out of it. */
	spent: moneySchema,
	bookedHours: z.number().min(0),
	/** "HH:MM" of the last booked event's end; null with nothing booked. */
	lastEnd: z.string().nullable(),
	/**
	 * How demanding the day was against the user's own usual days, 0–1 (the
	 * score's day load); null without enough calendar history to compare.
	 */
	heaviness: z.number().min(0).max(1).nullable(),
	/** Patterns with this day among their evidence. */
	patternIds: z.array(idSchema),
	/** Comparisons that counted this day as busy or free. */
	comparisonIds: z.array(z.string()),
});

export type Day = z.infer<typeof daySchema>;

/**
 * A day-level fact with its evidence (#239): what the user spends on busy days
 * against free days. Shown only when both sides have enough days and the gap
 * survives dropping the side's biggest day.
 */
export const dayComparisonSchema = z.object({
	/** Stable: "busy_free:<group>". */
	id: z.string(),
	/** "food" (eating out and delivery) or "all" spending. */
	group: z.enum(["food", "all"]),
	/** Rule-written, from the numbers only. */
	sentence: z.string().min(1),
	/** Busy: at least BUSY_HOURS booked. Free: nothing booked. */
	busy: z.object({
		days: z.number().int(),
		perDay: moneySchema,
		dates: z.array(dateSchema),
	}),
	free: z.object({
		days: z.number().int(),
		perDay: moneySchema,
		dates: z.array(dateSchema),
	}),
	/** perDay of the higher side over the lower, rounded to 1 decimal. */
	ratio: z.number(),
	/** Which side spends more. */
	higher: z.enum(["busy", "free"]),
});

export type DayComparison = z.infer<typeof dayComparisonSchema>;

/** `GET /api/days?to=YYYY-MM-DD&count=N`: newest day first. */
export const daysResponseSchema = z.object({
	days: z.array(daySchema),
	comparisons: z.array(dayComparisonSchema),
	/** False with no calendar connected (or nothing in it yet). */
	calendar: z.boolean(),
	/** The first day with any calendar event or purchase, for the strip. */
	firstDay: dateSchema.nullable(),
});

export type DaysResponse = z.infer<typeof daysResponseSchema>;

export const daysQuerySchema = z.object({
	to: dateSchema.optional(),
	count: z.coerce.number().int().min(1).max(31).default(14),
});

/** What one connection gave Moosa (#239), for its row in Settings. */
export const sourceGiftSchema = z.object({
	source: z.enum(["calendar", "workouts", "bank", "statement"]),
	/** Events, workouts or purchases Moosa holds from it. */
	items: z.number().int().min(0),
	from: dateSchema.nullable(),
	to: dateSchema.nullable(),
	/** Patterns found with it, as shown on Your days. */
	patterns: z.array(z.object({ id: idSchema, title: z.string() })),
	/** Comparisons found with it (the calendar's busy and free days). */
	comparisons: z.number().int().min(0),
	/** One plain sentence: what it gave, or what it still needs. */
	line: z.string().min(1),
});

export type SourceGift = z.infer<typeof sourceGiftSchema>;

/** `GET /api/days/sources`. */
export const sourceGiftsResponseSchema = z.object({
	sources: z.array(sourceGiftSchema),
});

export type SourceGiftsResponse = z.infer<typeof sourceGiftsResponseSchema>;
