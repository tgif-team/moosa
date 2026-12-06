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
	/** Added by the user in Moosa (#268), not from a connected calendar. */
	yours: z.boolean(),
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
	/**
	 * The day's plan in short (#268): a set plan on any day, or the plan as
	 * it stands on a day still ahead. Null for a past day without a plan.
	 */
	plan: z
		.object({
			set: z.boolean(),
			items: z.number().int().min(0),
			expected: moneySchema,
		})
		.nullable(),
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

/**
 * `GET /api/days?to=YYYY-MM-DD&count=N`: newest day first. `to` may be up
 * to PLAN_DAYS_AHEAD days ahead (#268); older pages pass the day before the
 * oldest they hold.
 */
export const daysResponseSchema = z.object({
	days: z.array(daySchema),
	comparisons: z.array(dayComparisonSchema),
	/** False with no calendar connected (or nothing in it yet). */
	calendar: z.boolean(),
	/** The first day with any calendar event or purchase, ever: where back-scroll ends. */
	firstDay: dateSchema.nullable(),
	/** True when there are days before the oldest one sent. */
	more: z.boolean(),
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

/* ------------------------------------------------------------------ */
/* Plan, live, learn (#268)                                            */
/* ------------------------------------------------------------------ */

/** How far ahead a day can be planned. */
export const PLAN_DAYS_AHEAD = 7;
/** Longest title for an event the user adds. */
export const DAY_EVENT_TITLE_MAX = 80;
/** Longest sentence told to Moosa about a day. */
export const DAY_TELL_MAX = 400;

/**
 * Moosa's estimate of what one planned item costs, from the user's own
 * history: the times something like it happened and what was spent around
 * it. `usual` is the median; `low`/`high` the middle half. Null amounts
 * when there is no history yet.
 */
export const costEstimateSchema = z.object({
	usual: moneySchema.nullable(),
	low: moneySchema.nullable(),
	high: moneySchema.nullable(),
	/** How many past times it rests on. */
	basis: z.number().int().min(0),
	/** Something bought there now and then: "a shake, 40% of the time, 1 500 Ft". */
	extra: z
		.object({
			label: z.string().min(1),
			chance: z.number().min(0).max(1),
			amount: moneySchema,
		})
		.nullable(),
	/** One line, model-worded from the numbers above (rule-written without the model). */
	line: z.string().min(1),
});

export type CostEstimate = z.infer<typeof costEstimateSchema>;

/** One thing on a planned day: a calendar event, one the user added, or a spend with no time. */
export const planItemSchema = z.object({
	/** The plan item's id, or `event:<calendar event id>` before the plan is set. */
	id: z.string().min(1),
	/** The calendar event behind it, when there is one. */
	eventId: z.string().nullable(),
	title: z.string().min(1),
	/** Local minutes after midnight; null for a spend with no time. */
	startMin: z.number().int().nullable(),
	endMin: z.number().int().nullable(),
	/** "calendar": from a connected calendar; "you": added in Moosa. */
	source: z.enum(["calendar", "you"]),
	estimate: costEstimateSchema,
	/** What the plan counts for it: the user's own figure, else Moosa's usual. */
	expected: moneySchema,
	/** True when the user set `expected` themselves. */
	yours: z.boolean(),
	/** Goals its usual spending counts toward. */
	goalIds: z.array(idSchema),
	/** Past days only: what was really spent around it. */
	actual: moneySchema.nullable(),
});

export type PlanItem = z.infer<typeof planItemSchema>;

/** A goal the day touches, with what the plan does to it. */
export const planGoalSchema = z.object({
	goalId: idSchema,
	/** The goal's own words. */
	words: z.string().min(1),
	/** What the plan expects to put toward it. */
	expected: moneySchema,
	/** Room left on a limit for its period before this day; null for other kinds. */
	left: moneySchema.nullable(),
	/** "day", "week" or "month" for a limit. */
	period: z.enum(["day", "week", "month"]).nullable(),
});

export type PlanGoal = z.infer<typeof planGoalSchema>;

/** The one change Moosa suggests for a planned day. */
export const planSuggestionSchema = z.object({
	id: z.string().min(1),
	/** Model-worded, from `action` and the goal. */
	text: z.string().min(1),
	goalId: idSchema.nullable(),
	/** What "Do it" changes in the plan. */
	action: z.discriminatedUnion("type", [
		/** Plan less for one item ("Dinner: 6 000 Ft instead of 8 500 Ft"). */
		z.object({
			type: z.literal("lower"),
			itemId: z.string().min(1),
			to: moneySchema,
		}),
		/** Add an item to the plan ("Pack lunch", 0 Ft). */
		z.object({
			type: z.literal("add"),
			title: z.string().min(1),
			amount: moneySchema,
		}),
	]),
	/** What it saves against the plan. */
	saves: moneySchema,
	/** Null until answered. */
	answer: z.enum(["accepted", "skipped"]).nullable(),
});

export type PlanSuggestion = z.infer<typeof planSuggestionSchema>;

/** What a day's money is measured against. */
export const planRoomSchema = z.object({
	/** "balance": safe to spend from the balance (#270); "budget": the month's budget per day left. */
	kind: z.enum(["balance", "budget"]),
	amount: moneySchema,
});

export type PlanRoom = z.infer<typeof planRoomSchema>;

/**
 * `GET /api/days/plan/:date`: one day's plan. A future day (today included)
 * is the plan as it stands; a past day is plan against actual.
 */
export const dayPlanSchema = z.object({
	date: dateSchema,
	/** "ahead": tomorrow or later; "today"; "past". */
	when: z.enum(["ahead", "today", "past"]),
	/** True once the user set the plan (or changed any part of it). */
	set: z.boolean(),
	items: z.array(planItemSchema),
	/** Everyday spending outside the items, on a usual day. */
	rest: moneySchema,
	/** Items plus the rest. */
	expected: moneySchema,
	room: planRoomSchema.nullable(),
	goals: z.array(planGoalSchema),
	suggestion: planSuggestionSchema.nullable(),
	/** A line the user kept from a suggestion: "Pack lunch". */
	intentions: z.array(z.string()),
	/** Past and today: what was spent so far. */
	spent: moneySchema.nullable(),
	/** Past days: one model-written conclusion; null while not yet written or nothing to say. */
	conclusion: z.string().nullable(),
	/** Sentences the user told Moosa about this day. */
	told: z.array(z.object({ id: idSchema, words: z.string() })),
});

export type DayPlan = z.infer<typeof dayPlanSchema>;

/** `POST /api/calendar/events`: an event the user adds (#268). */
export const createDayEventSchema = z
	.object({
		date: dateSchema,
		title: z.string().trim().min(1).max(DAY_EVENT_TITLE_MAX),
		/** Local minutes after midnight; both null for an all-day item. */
		startMin: z.number().int().min(0).max(1439).nullable(),
		endMin: z
			.number()
			.int()
			.min(1)
			.max(1440 * 2)
			.nullable(),
		/** The user's own figure for what it will cost, whole units. */
		expected: z.number().int().min(0).max(10_000_000).nullable().optional(),
	})
	.strict()
	.refine(
		(e) =>
			(e.startMin === null) === (e.endMin === null) &&
			(e.startMin === null || (e.endMin as number) > e.startMin),
		"An event needs a start before its end, or neither.",
	);

export type CreateDayEvent = z.infer<typeof createDayEventSchema>;

export const createdDayEventSchema = z.object({ id: idSchema });

/** `PATCH /api/days/plan/:date/items/:id`: the user's own figure, or null for Moosa's. */
export const setPlanItemSchema = z
	.object({ expected: z.number().int().min(0).max(10_000_000).nullable() })
	.strict();

/** `POST /api/days/plan/:date/suggestion`. */
export const answerSuggestionSchema = z
	.object({ id: z.string().min(1), answer: z.enum(["accepted", "skipped"]) })
	.strict();

/** `POST /api/days/plan/:date/spend`: a spend with no time ("Lunch out"). */
export const addPlanSpendSchema = z
	.object({
		title: z.string().trim().min(1).max(DAY_EVENT_TITLE_MAX),
		expected: z.number().int().min(0).max(10_000_000),
	})
	.strict();

/** `POST /api/days/tell`: a sentence about a day, in the user's words. */
export const tellDaySchema = z
	.object({
		date: dateSchema,
		words: z.string().trim().min(1).max(DAY_TELL_MAX),
	})
	.strict();

/** One thing Moosa read from a told sentence, for the user to confirm. */
export const tellDraftSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("event"),
		title: z.string().min(1).max(DAY_EVENT_TITLE_MAX),
		startMin: z.number().int().min(0).max(1439).nullable(),
		endMin: z.number().int().min(1).max(2880).nullable(),
	}),
	z.object({
		type: z.literal("purchase"),
		what: z.string().min(1).max(80),
		amount: z.number().int().positive().max(10_000_000),
		/** Null when the sentence gave no time. */
		atMin: z.number().int().min(0).max(1439).nullable(),
	}),
]);

export type TellDraft = z.infer<typeof tellDraftSchema>;

export const tellDayResponseSchema = z.object({
	/** The kept sentence. */
	id: idSchema,
	drafts: z.array(tellDraftSchema).max(6),
	/** Moosa's one-line answer. */
	reply: z.string().min(1),
});

export type TellDayResponse = z.infer<typeof tellDayResponseSchema>;

/**
 * `GET /api/days/insights` (#268): 2–3 cards on what the user's days do to
 * their money, each with a number, the goal it touches and one action.
 * The facts are rules; the words are the model's.
 */
export const dayInsightSchema = z.object({
	id: z.string().min(1),
	/** The number that matters, as shown big: "2.1×", "6 500 Ft". */
	figure: z.string().min(1),
	/** What the figure is, short: "on busy days". */
	unit: z.string(),
	/** Model-worded title, one sentence. */
	title: z.string().min(1),
	/** One more line: the evidence or what it means for tomorrow. */
	detail: z.string().min(1),
	goal: z.object({ id: idSchema, words: z.string() }).nullable(),
	action: z.discriminatedUnion("type", [
		/** Add an item to a day's plan. */
		z.object({
			type: z.literal("plan"),
			label: z.string().min(1),
			date: dateSchema,
			title: z.string().min(1),
			amount: moneySchema,
		}),
		/** Open a day's plan. */
		z.object({
			type: z.literal("open_day"),
			label: z.string().min(1),
			date: dateSchema,
		}),
		/** Open Moosa with a question about it. */
		z.object({
			type: z.literal("ask"),
			label: z.string().min(1),
			question: z.string().min(1),
		}),
	]),
	/** The days it rests on, for "see the days". */
	dates: z.array(dateSchema),
});

export type DayInsight = z.infer<typeof dayInsightSchema>;

export const dayInsightsResponseSchema = z.object({
	insights: z.array(dayInsightSchema).max(3),
});

export type DayInsightsResponse = z.infer<typeof dayInsightsResponseSchema>;
