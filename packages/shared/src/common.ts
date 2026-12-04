import { z } from "zod";

export const idSchema = z.guid();
export const dateTimeSchema = z.iso.datetime();
export const dateSchema = z.iso.date();
export const currencySchema = z.string().regex(/^[A-Z]{3}$/);
export const decimalSchema = z.string().regex(/^\d+(\.\d+)?$/);

export const moneySchema = z.object({
	amount: decimalSchema,
	currency: currencySchema,
});

export type Money = z.infer<typeof moneySchema>;
