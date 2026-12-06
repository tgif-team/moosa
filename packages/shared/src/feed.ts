import { z } from "zod";
import { signedMoneySchema } from "./balance";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";
import { counterpartyKeySchema } from "./money";
import { purchaseContextKindSchema } from "./purchase-context";

// The Money feed (#267): every transaction as one continuous thread, with the
// balance at any moment, like a bank app, in Moosa's own look.

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const monthSchema = z.string().regex(MONTH_RE);

export const FEED_FILTERS = [
	"unplanned",
	"biggest",
	"in",
	"friends",
	"bills",
] as const;
export const feedFilterSchema = z.enum(FEED_FILTERS);
export type FeedFilter = z.infer<typeof feedFilterSchema>;

export const feedItemSchema = z.object({
	id: idSchema,
	kind: z.enum(["out", "in"]),
	/** The shop or person, as the user sees it. */
	title: z.string(),
	/** "Food delivery", "Salary or wages"; null when unknown. */
	detail: z.string().nullable(),
	category: z.string().nullable(),
	money: moneySchema,
	date: dateSchema,
	/** Local "HH:MM"; null when the bank gave only the date. */
	time: z.string().nullable(),
	occurredAt: dateTimeSchema,
	/** A known shop's website, the key into the response's `logos` (#308); null: initials. */
	logo: z.string().nullable(),
	/** "WO", "NA": shown when there is no logo. */
	initials: z.string(),
	person: z.boolean(),
	/** Rent, bills, "not spending". */
	fixed: z.boolean(),
	/** Bought on impulse: the user said so, or it fits one of their patterns. */
	unplanned: z.boolean(),
	said: purchaseContextKindSchema.nullable(),
	/** Paid in cash: it doesn't move the balance. */
	cash: z.boolean(),
	/** The balance right after it; null for cash or without a balance. */
	balanceAfter: signedMoneySchema.nullable(),
	key: counterpartyKeySchema.nullable(),
	/** #317: the trip or event it is part of. */
	group: z.object({ id: idSchema, name: z.string() }).nullable().optional(),
});
export type FeedItem = z.infer<typeof feedItemSchema>;

export const feedDaySchema = z.object({
	date: dateSchema,
	/** In minus out that day, cash left out. */
	net: signedMoneySchema,
	/** The balance at the end of the day; null without a balance. */
	balance: signedMoneySchema.nullable(),
	items: z.array(feedItemSchema),
});
export type FeedDay = z.infer<typeof feedDaySchema>;

export const feedMonthSchema = z.object({
	month: monthSchema,
	/** Newest first. */
	days: z.array(feedDaySchema),
	in: moneySchema,
	out: moneySchema,
	/** The months with anything in them, newest first: the tabs. */
	months: z.array(monthSchema),
});
export type FeedMonth = z.infer<typeof feedMonthSchema>;

export const feedQuerySchema = z.object({ month: monthSchema });

export const feedSearchQuerySchema = z.object({
	q: z.string().trim().max(60).optional(),
	filter: feedFilterSchema.optional(),
	/** Filters look at one month; search looks at the whole last year. */
	month: monthSchema.optional(),
	/** One category's purchases ("Where it went"), within `from`–`to`. */
	category: z
		.string()
		.regex(/^[a-z_]{2,30}$/)
		.optional(),
	from: dateSchema.optional(),
	to: dateSchema.optional(),
});
export type FeedSearchQuery = z.infer<typeof feedSearchQuerySchema>;

export const feedSearchSchema = z.object({
	days: z.array(feedDaySchema),
	count: z.number().int().min(0),
	total: moneySchema.nullable(),
});
export type FeedSearch = z.infer<typeof feedSearchSchema>;

/** The transaction detail sheet (#267): one item and the day around it. */
export const feedDetailSchema = z.object({
	item: feedItemSchema,
	/** "Long day: 7 hours booked", from the calendar; null when unknown. */
	dayLine: z.string().nullable(),
	/** The other things that day, for "That day". */
	sameDay: z.array(feedItemSchema),
	/** The user's own words about it. */
	note: z.string().nullable(),
	/** Only a purchase from the bank or a notification can be re-sorted. */
	canRecategorise: z.boolean(),
});
export type FeedDetail = z.infer<typeof feedDetailSchema>;

export const recategoriseSchema = z.object({
	category: z.string().regex(/^[a-z_]{2,30}$/),
	/** "one": just this purchase; "shop": every purchase there, past and future. */
	scope: z.enum(["one", "shop"]),
});
export type Recategorise = z.infer<typeof recategoriseSchema>;

export const feedNoteSchema = z.object({
	note: z.string().trim().max(280),
});
