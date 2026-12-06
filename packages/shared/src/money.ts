import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";

// Incomes and payments to and from people (#199).

export const INCOME_CATEGORIES = [
	"salary",
	"allowance",
	"scholarship",
	"refund",
	"paid_back",
	"gift",
	"own_account",
	"other_income",
] as const;

export const INCOME_LABELS: Readonly<Record<string, string>> = {
	salary: "Salary or wages",
	allowance: "From family",
	scholarship: "Scholarship",
	refund: "Refund",
	paid_back: "Paid back to you",
	gift: "Gift",
	own_account: "From your own account",
	other_income: "Other income",
	interest: "Interest",
	student_loan: "Student loan",
	benefit: "State benefit",
	from_savings: "From your savings",
};

/** The answers offered for a payment out to someone, in this order. */
export const PERSON_OUT_CATEGORIES = [
	"restaurant",
	"groceries",
	"rent",
	"shopping",
	"entertainment",
	"transport",
	"fitness",
	"health",
	"saved",
	"transfer",
	"other",
] as const;

/** The user's own words about a shop, a person or a payment in (#235). */
export const NOTE_MAX = 280;
/**
 * #265: the question deck holds every unanswered question from the last
 * 90 days (`ASK_DAYS` in the API), at most this many, biggest first.
 */
export const ASK_MAX = 50;

export const directionSchema = z.enum(["in", "out"]);
export type Direction = z.infer<typeof directionSchema>;

/** A key from `merchantKey`: lowercase letters and digits. */
export const counterpartyKeySchema = z.string().regex(/^[a-z0-9]{1,80}$/);

export const moneyInItemSchema = z.object({
	id: idSchema,
	money: moneySchema,
	payer: z.string().nullable(),
	key: counterpartyKeySchema,
	category: z.string().nullable(),
	note: z.string().nullable(),
	occurredAt: dateTimeSchema,
});
export type MoneyInItem = z.infer<typeof moneyInItemSchema>;

export const moneyInQuerySchema = z.object({ date: dateSchema });

export const categoryGuessSchema = z.object({
	category: z.string().min(1),
	why: z.string().min(1),
});
export type CategoryGuess = z.infer<typeof categoryGuessSchema>;

/** Someone Moosa doesn't know yet, with their payments in one direction. */
export const counterpartyAskSchema = z.object({
	key: counterpartyKeySchema,
	direction: directionSchema,
	name: z.string(),
	count: z.number().int().positive(),
	total: moneySchema,
	lastAt: dateTimeSchema,
	guess: categoryGuessSchema.nullable(),
	/**
	 * #265: every payment the question covers, newest first, so a merged
	 * card can list them (date, time, amount). Optional for older payloads.
	 */
	payments: z
		.array(
			z.object({
				occurredAt: dateTimeSchema,
				amount: moneySchema,
				/** #317: the payment itself (out only), so each can be answered on its own. */
				id: idSchema.optional(),
			}),
		)
		.optional(),
});
export type CounterpartyAsk = z.infer<typeof counterpartyAskSchema>;

export const counterpartyLabelSchema = z.object({
	direction: directionSchema,
	category: z.string().min(1).max(40),
	note: z.string().trim().max(NOTE_MAX).nullable(),
	/** #235: the goal the user said this shop's purchases serve. */
	goalId: idSchema.nullable().optional(),
});
export type CounterpartyLabel = z.infer<typeof counterpartyLabelSchema>;

/** What Moosa knows about the other side of one purchase. */
export const counterpartyOfSchema = z.object({
	key: counterpartyKeySchema,
	direction: directionSchema,
	label: counterpartyLabelSchema.nullable(),
	/** True when no answer was given and no rule knew it. */
	unknown: z.boolean(),
	guess: categoryGuessSchema.nullable(),
});
export type CounterpartyOf = z.infer<typeof counterpartyOfSchema>;

export const memoryAidSchema = z.object({
	id: idSchema,
	occurredAt: dateTimeSchema,
	dateOnly: z.boolean(),
	amount: moneySchema,
	place: z.string().nullable(),
	events: z.array(
		z.object({
			title: z.string(),
			startsAt: dateTimeSchema,
			endsAt: dateTimeSchema,
		}),
	),
	nearby: z.array(
		z.object({
			merchant: z.string().nullable(),
			occurredAt: dateTimeSchema,
			dateOnly: z.boolean(),
			amount: moneySchema,
		}),
	),
});
export type MemoryAid = z.infer<typeof memoryAidSchema>;

export const memoryAidsSchema = z.object({
	purchases: z.array(memoryAidSchema),
});
export type MemoryAids = z.infer<typeof memoryAidsSchema>;

export const savingDestinationSchema = z.object({
	key: counterpartyKeySchema,
	name: z.string(),
	saved: moneySchema,
	goalId: idSchema.nullable(),
	ask: z.boolean(),
});
export type SavingDestination = z.infer<typeof savingDestinationSchema>;

export const setSavingGoalSchema = z.object({ goalId: idSchema.nullable() });

export const directionQuerySchema = z.object({ direction: directionSchema });

export function incomeLabel(category: string): string {
	return INCOME_LABELS[category] ?? category.replace(/_/g, " ");
}

const NOT_KNOWN =
	/^(i dont know|dont know|dunno|idk|no idea|not sure|no clue|nem tudom|fogalmam sincs|nem emlekszem|passz)( (what )?(this|it)( one| is| was)?)?$/;

export function saysNotKnown(note: string | null | undefined): boolean {
	const n = (note ?? "")
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.toLowerCase()
		.replace(/[^a-z0-9 ]/g, "")
		.replace(/\s+/g, " ")
		.trim();
	return NOT_KNOWN.test(n);
}

export const incomeStreamSchema = z.object({
	key: counterpartyKeySchema,
	name: z.string().nullable(),
	kind: z.string().nullable(),
	assumed: z.boolean(),
	rhythm: z.enum(["weekly", "biweekly", "monthly"]),
	typical: moneySchema,
	count: z.number().int().positive(),
	next: dateTimeSchema,
});
export type IncomeStream = z.infer<typeof incomeStreamSchema>;

/** The month's money picture: a budget, where it came from, and the pace. */
export const budgetSchema = z.object({
	/** "yours" when the user set it, "income" when Moosa worked it out. */
	source: z.enum(["yours", "income"]).nullable(),
	monthly: moneySchema.nullable(),
	/** Regular income a month and rent and bills a month, when known. */
	income: moneySchema.nullable(),
	fixed: moneySchema.nullable(),
	/** Everyday spending since the 1st, rent and bills left out. */
	spent: moneySchema.nullable(),
	daysLeft: z.number().int().min(0),
	payday: dateTimeSchema.nullable(),
	streams: z.array(incomeStreamSchema),
});
export type Budget = z.infer<typeof budgetSchema>;

export const setBudgetSchema = z.object({
	/** Whole currency units; null goes back to Moosa's figure. */
	amount: z.number().int().positive().max(100_000_000).nullable(),
	currency: z.string().length(3).optional(),
});
