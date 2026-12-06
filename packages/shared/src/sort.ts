import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";
import { counterpartyKeySchema, directionSchema } from "./money";
import { GROUP_NAME_MAX, PURPOSE_NOTE_MAX } from "./payments";

// Sorting your spending (#317): the payments Moosa still needs a word on, one
// tap to file each, and everything you've paid to or got from one shop or
// person, all time.

/**
 * Why a payment is waiting: no category yet (or "Other"), Moosa's own
 * unconfirmed guess, or a payment to a person nobody has explained.
 */
export const SORT_REASONS = ["unsorted", "guess", "person"] as const;
export const sortReasonSchema = z.enum(SORT_REASONS);
export type SortReason = z.infer<typeof sortReasonSchema>;

export const sortChoiceSchema = z.object({ id: z.string(), label: z.string() });
export type SortChoice = z.infer<typeof sortChoiceSchema>;

export const sortGroupRefSchema = z.object({ id: idSchema, name: z.string() });

export const toSortItemSchema = z.object({
	id: idSchema,
	title: z.string(),
	money: moneySchema,
	date: dateSchema,
	time: z.string().nullable(),
	/** The tile it counts in now; null: Other. */
	category: z.string().nullable(),
	why: sortReasonSchema,
	person: z.boolean(),
	/** Moosa's pick, highlighted before any tap. People: only from your own answers. */
	suggestion: z.object({ category: z.string(), why: z.string() }).nullable(),
	/** The answers to offer, the suggestion first. */
	choices: z.array(sortChoiceSchema),
	group: sortGroupRefSchema.nullable(),
	logo: z.string().nullable(),
	initials: z.string(),
	key: counterpartyKeySchema.nullable(),
});
export type ToSortItem = z.infer<typeof toSortItemSchema>;

export const toSortSchema = z.object({
	/** Newest first. */
	items: z.array(toSortItemSchema),
	total: moneySchema.nullable(),
	/** How many of them are payments to people. */
	people: z.number().int().nonnegative(),
});
export type ToSort = z.infer<typeof toSortSchema>;

export const toSortQuerySchema = z.object({
	from: dateSchema,
	to: dateSchema,
});

/** One payment's answer; absent fields stay as they are, null clears. */
export const sortSaveSchema = z.object({
	category: z.string().max(40).nullable().optional(),
	note: z.string().max(PURPOSE_NOTE_MAX).nullable().optional(),
	group: z.string().trim().max(GROUP_NAME_MAX).nullable().optional(),
});
export type SortSave = z.infer<typeof sortSaveSchema>;

export const sortStateSchema = z.object({
	category: z.string().nullable(),
	note: z.string().nullable(),
	group: z.string().nullable(),
});
export type SortState = z.infer<typeof sortStateSchema>;

export const sortSavedSchema = z.object({
	before: sortStateSchema.nullable(),
	after: sortStateSchema.nullable(),
});
export type SortSaved = z.infer<typeof sortSavedSchema>;

/** "Same for all payments to them": null forgets the answer for them. */
export const sortAllSchema = z.object({
	category: z.string().max(40).nullable(),
});
export type SortAll = z.infer<typeof sortAllSchema>;

export const sortAllSavedSchema = z.object({
	/** What was said for them before, for Undo; null: nothing. */
	before: z.string().nullable(),
	/** How many other payments moved. */
	moved: z.number().int().nonnegative(),
});
export type SortAllSaved = z.infer<typeof sortAllSavedSchema>;

// All-time history with one shop or person.

export const historyQuerySchema = z.object({ key: counterpartyKeySchema });

export const historyRowSchema = z.object({
	id: idSchema,
	direction: directionSchema,
	title: z.string(),
	money: moneySchema,
	occurredAt: dateTimeSchema,
	category: z.string().nullable(),
	group: sortGroupRefSchema.nullable(),
});
export type HistoryRow = z.infer<typeof historyRowSchema>;

export const historyMonthSchema = z.object({
	/** "2026-12". */
	month: z.string(),
	out: moneySchema,
	in: moneySchema,
});

export const historySchema = z.object({
	key: counterpartyKeySchema,
	name: z.string(),
	person: z.boolean(),
	/** Each side's all-time total, count and typical payment; null when there is none. */
	out: z
		.object({
			total: moneySchema,
			count: z.number().int().nonnegative(),
			usual: moneySchema,
		})
		.nullable(),
	in: z
		.object({
			total: moneySchema,
			count: z.number().int().nonnegative(),
			usual: moneySchema,
		})
		.nullable(),
	first: dateTimeSchema.nullable(),
	/** The last 12 months, oldest first. */
	months: z.array(historyMonthSchema),
	/** Newest first. */
	rows: z.array(historyRowSchema),
});
export type History = z.infer<typeof historySchema>;

// "The first was a ride, the 1 Ft ones were just testing": words about
// several payments to one person, split across them (#317).
export const SPLIT_MAX = 12;

export const splitWordsSchema = z.object({
	ids: z.array(idSchema).min(1).max(SPLIT_MAX),
	words: z.string().trim().min(1).max(PURPOSE_NOTE_MAX),
});
export type SplitWords = z.infer<typeof splitWordsSchema>;

export const splitResultSchema = z.object({
	/** False: Moosa couldn't read them (AI off or unsure); nothing was picked. */
	ai: z.boolean(),
	lines: z.array(
		z.object({ id: idSchema, choice: sortChoiceSchema.nullable() }),
	),
});
export type SplitResult = z.infer<typeof splitResultSchema>;
