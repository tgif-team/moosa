import { z } from "zod";
import { currencySchema, dateTimeSchema } from "./common";

// The live balance (#270): told once, or read from the bank, then moved by
// every transaction Moosa sees.

/** Money that can be below zero (an overdraft, a day that went out). */
export const signedMoneySchema = z.object({
	amount: z.string().regex(/^-?\d+(\.\d+)?$/),
	currency: currencySchema,
});
export type SignedMoney = z.infer<typeof signedMoneySchema>;

/** "bank": read from the bank; "you": the user typed it. */
export const balanceSourceSchema = z.enum(["bank", "you"]);
export type BalanceSource = z.infer<typeof balanceSourceSchema>;

/** Days after the user's own entry before Moosa asks "Right?". */
export const BALANCE_CHECK_DAYS = 14;

export const balanceAccountSchema = z.object({
	/** "Revolut ••4821", "Revolut EUR". */
	label: z.string(),
	money: signedMoneySchema,
	/** In the balance's currency; null when it is that currency already or no rate. */
	converted: signedMoneySchema.nullable(),
});
export type BalanceAccount = z.infer<typeof balanceAccountSchema>;

export const balanceSchema = z.object({
	/** Null until the user tells Moosa or a bank gives one. */
	money: signedMoneySchema.nullable(),
	source: balanceSourceSchema.nullable(),
	/** When the bank said it, or when the user typed it. */
	asOf: dateTimeSchema.nullable(),
	/** The user's own entry is 14 days old: ask "Moosa thinks … Right?". */
	checkDue: z.boolean(),
	accounts: z.array(balanceAccountSchema),
	/** An account in a currency with no rate today is left out of the total. */
	partial: z.boolean(),
});
export type Balance = z.infer<typeof balanceSchema>;

export const setBalanceSchema = z.object({
	amount: z.number().finite().min(-100_000_000).max(10_000_000_000),
	currency: currencySchema.optional(),
});
export type SetBalance = z.infer<typeof setBalanceSchema>;

/** One part of how safe-to-spend was worked out, for "How Moosa got this". */
export const safePartSchema = z.object({
	label: z.string(),
	money: signedMoneySchema,
});

/** Safe to spend per day until payday (#270). */
export const safeToSpendSchema = z.object({
	/** Null without a balance. */
	perDay: signedMoneySchema.nullable(),
	/** What is left to spend in all until `until`, after bills and saving. */
	left: signedMoneySchema.nullable(),
	days: z.number().int().min(1),
	/** The next payday, or the month's end when Moosa doesn't know one. */
	until: dateTimeSchema,
	untilPayday: z.boolean(),
	/** Balance, minus bills still due, minus saving set aside. */
	parts: z.array(safePartSchema),
});
export type SafeToSpend = z.infer<typeof safeToSpendSchema>;
