import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";
import { counterpartyKeySchema } from "./money";
import { purchaseContextKindSchema } from "./purchase-context";

// Your money over any period (#238): a day, a week, a month or a range.

export const PERIOD_UNITS = ["day", "week", "month", "custom"] as const;
export const periodUnitSchema = z.enum(PERIOD_UNITS);
export type PeriodUnit = z.infer<typeof periodUnitSchema>;

/** How far back a period may start, and how long a custom range may be. */
export const PERIOD_BACK_DAYS = 366;
export const PERIOD_MAX_DAYS = 366;
/** Up to this many days the bars are days; beyond it, weeks. */
export const PERIOD_DAY_BARS_MAX = 31;

export const periodQuerySchema = z.object({
	from: dateSchema,
	to: dateSchema,
	unit: periodUnitSchema.default("custom"),
});
export type PeriodQuery = z.infer<typeof periodQuerySchema>;

/** One line of the period's lists: a purchase out or money in. */
export const periodRowSchema = z.object({
	id: idSchema,
	kind: z.enum(["purchase", "in"]),
	/** The shop or the person, as the user sees it (names stay on the phone). */
	title: z.string(),
	/** The category in words, "Food delivery", "Paid back to you"; null when unknown. */
	detail: z.string().nullable(),
	money: moneySchema,
	date: dateSchema,
	/** Local "HH:MM"; null when only the date is known. */
	time: z.string().nullable(),
	occurredAt: dateTimeSchema,
	/** The user's (or the AI's) answer to "what was going on?". */
	said: purchaseContextKindSchema.nullable(),
	/** Rent, bills and "not spending": not counted in what was spent. */
	fixed: z.boolean(),
	/** A payment to or from a person. */
	person: z.boolean(),
	/** The other side's key, for "Who's this?" on money in. */
	key: counterpartyKeySchema.nullable(),
	/** Money in nobody has said anything about yet. */
	unknown: z.boolean(),
});
export type PeriodRow = z.infer<typeof periodRowSchema>;

/** The middle half of the comparable periods, and their median. */
export const usualRangeSchema = z.object({
	low: moneySchema,
	median: moneySchema,
	high: moneySchema,
});
export type UsualRange = z.infer<typeof usualRangeSchema>;

export const periodUsualSchema = z.object({
	range: usualRangeSchema,
	/**
	 * "periods": the same stretch of earlier weeks, months or days.
	 * "weeks": too few of those, so the last weeks scaled to this length.
	 */
	basis: z.enum(["periods", "weeks"]),
	/** How many earlier periods (or weeks) it is made of. */
	samples: z.number().int().min(1),
	/** The words for what it is compared with: "your last 8 weeks". */
	against: z.string(),
});
export type PeriodUsual = z.infer<typeof periodUsualSchema>;

export const periodBarSchema = z.object({
	from: dateSchema,
	to: dateSchema,
	/** "M", "12", "Week of 3 Nov". */
	label: z.string(),
	spent: moneySchema,
	/** Today, or a day still to come in the period. */
	today: z.boolean(),
	future: z.boolean(),
	/** A long or deadline day, by the user's own calendar. */
	heavy: z.boolean(),
});
export type PeriodBar = z.infer<typeof periodBarSchema>;

export const periodCategorySchema = z.object({
	category: z.string(),
	label: z.string(),
	spent: moneySchema,
	/** Of everyday spending, 0–1. */
	share: z.number().min(0).max(1),
	count: z.number().int().min(0),
	usual: usualRangeSchema.nullable(),
	/** "new": nothing on it in the stretches the usual is made of. */
	status: z.enum(["above", "within", "below", "new"]).nullable(),
});
export type PeriodCategory = z.infer<typeof periodCategorySchema>;

export const impulseRowSchema = z.object({
	row: periodRowSchema,
	/** "said": the user's (or AI's) answer; "looks": matches a pattern of theirs. */
	source: z.enum(["said", "looks"]),
	/** "You said: just wanted it", "Looks like your long Tuesdays". */
	reason: z.string(),
});
export type ImpulseRow = z.infer<typeof impulseRowSchema>;

export const periodPersonSchema = z.object({
	key: counterpartyKeySchema,
	name: z.string(),
	sent: moneySchema,
	back: moneySchema,
});
export type PeriodPerson = z.infer<typeof periodPersonSchema>;

export const periodDaySchema = z.object({
	date: dateSchema,
	spent: moneySchema,
	in: moneySchema,
	/** One line on what the day was like, from the calendar; null when unknown. */
	context: z.string().nullable(),
	rows: z.array(periodRowSchema),
});
export type PeriodDay = z.infer<typeof periodDaySchema>;

/** One line of "why" per section, from context. Null when Moosa has none. */
export const periodWhySchema = z.object({
	headline: z.string(),
	days: z.string().nullable(),
	categories: z.string().nullable(),
	impulse: z.string().nullable(),
	moneyIn: z.string().nullable(),
	friends: z.string().nullable(),
});
export type PeriodWhy = z.infer<typeof periodWhySchema>;

export const periodSummarySchema = z.object({
	from: dateSchema,
	to: dateSchema,
	/** The last day with data so far: `to`, or today for a period still running. */
	through: dateSchema,
	unit: periodUnitSchema,
	/** "1–30 November", "This week". */
	label: z.string(),
	currency: z.string(),
	/** Everyday spending; rent, bills and "not spending" left out. */
	spent: moneySchema,
	fixed: moneySchema,
	in: moneySchema,
	purchases: z.number().int().min(0),
	usual: periodUsualSchema.nullable(),
	/** Spent against the usual median, signed; null without a usual. */
	delta: moneySchema
		.extend({ sign: z.enum(["up", "down", "same"]) })
		.nullable(),
	bars: z.array(periodBarSchema),
	/** "day" or "week". */
	barUnit: z.enum(["day", "week"]),
	categories: z.array(periodCategorySchema),
	biggest: z.array(periodRowSchema),
	impulse: z.object({
		total: moneySchema,
		rows: z.array(impulseRowSchema),
		/** Everyday purchases with no answer yet. */
		unanswered: z.number().int().min(0),
	}),
	moneyIn: z.object({
		rows: z.array(periodRowSchema),
		/** What it was ("Salary or wages"), or who sent it when that's unknown. */
		bySource: z.array(
			z.object({ label: z.string(), money: moneySchema, payer: z.boolean() }),
		),
	}),
	friends: z.object({
		sent: moneySchema,
		back: moneySchema,
		/** back − sent, signed. */
		net: moneySchema.extend({ sign: z.enum(["up", "down", "same"]) }),
		people: z.array(periodPersonSchema),
	}),
	/** Newest first, only days with something on them. */
	days: z.array(periodDaySchema),
	why: periodWhySchema,
	/** For Ask Moosa: "Explain 1–30 November". */
	ask: z.string(),
});
export type PeriodSummary = z.infer<typeof periodSummarySchema>;

/**
 * What the Money hero's one insight lets you do (#267, D7): set a limit on
 * the category that ran over, open the purchases behind it, or open a panel.
 */
export const periodActionSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("limit"),
		category: z.string(),
		/** "Food delivery". */
		label: z.string(),
		cap: moneySchema,
		period: z.enum(["week", "month"]),
	}),
	z.object({
		kind: z.literal("filter"),
		filter: z.enum(["unplanned", "biggest", "in", "friends", "bills"]),
		count: z.number().int().min(1),
	}),
	z.object({
		kind: z.literal("panel"),
		panel: z.enum(["where", "in", "friends"]),
		/** A category to open straight away inside "Where it went". */
		category: z.string().nullable(),
	}),
]);
export type PeriodAction = z.infer<typeof periodActionSchema>;

/** GET /api/period/story: one sentence on the period, AI-written when it can be. */
export const periodStorySchema = z.object({
	text: z.string(),
	source: z.enum(["rules", "llm"]),
	/** The one thing to do about it; null when nothing is worth doing. */
	action: periodActionSchema.nullable().default(null),
});
export type PeriodStory = z.infer<typeof periodStorySchema>;
