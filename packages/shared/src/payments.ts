import { z } from "zod";
import { dateTimeSchema, idSchema, moneySchema } from "./common";
import { categoryGuessSchema, INCOME_LABELS } from "./money";
import { CATEGORY_PRESETS, paymentPurposeSchema } from "./transaction";

export const PURPOSE_NOTE_MAX = 280;
export const GROUP_NAME_MAX = 60;

export const OUT_CATEGORIES: readonly string[] = [
	...CATEGORY_PRESETS,
	"rent",
	"utilities",
	"phone",
	"insurance",
	"subscription",
	"transfer",
	"saved",
	"gift",
];

export const IN_CATEGORIES: readonly string[] = Object.keys(INCOME_LABELS);

export const paymentSideSchema = z.enum(["out", "in"]);
export type PaymentSide = z.infer<typeof paymentSideSchema>;

export const splitPartSchema = z.enum(["half", "third", "quarter"]);

export const splitOfferSchema = z.object({
	moneyInId: idSchema,
	transactionId: idSchema,
	part: splitPartSchema,
	learned: z.boolean(),
	yours: moneySchema,
	purchase: z.object({
		name: z.string(),
		paid: moneySchema,
		occurredAt: dateTimeSchema,
	}),
	back: z.object({
		from: z.string(),
		amount: moneySchema,
		occurredAt: dateTimeSchema,
	}),
});
export type SplitOffer = z.infer<typeof splitOfferSchema>;

export const paymentDetailSchema = z.object({
	purpose: paymentPurposeSchema.nullable(),
	split: z
		.object({
			paid: moneySchema,
			others: z.array(
				z.object({
					splitId: idSchema,
					amount: moneySchema,
					from: z.string().nullable(),
					at: dateTimeSchema.nullable(),
				}),
			),
		})
		.nullable(),
	offer: splitOfferSchema.nullable(),
	suggested: categoryGuessSchema.nullable(),
	choices: z.array(z.object({ id: z.string(), label: z.string() })),
});
export type PaymentDetail = z.infer<typeof paymentDetailSchema>;

export const paymentGroupSchema = z.object({
	id: idSchema,
	name: z.string(),
	count: z.number().int().nonnegative(),
	totals: z.array(moneySchema),
	from: dateTimeSchema.nullable(),
	to: dateTimeSchema.nullable(),
});
export type PaymentGroup = z.infer<typeof paymentGroupSchema>;

export const paymentGroupDetailSchema = paymentGroupSchema.extend({
	payments: z.array(
		z.object({
			transactionId: idSchema,
			name: z.string(),
			money: moneySchema,
			occurredAt: dateTimeSchema,
		}),
	),
	moneyIn: z.array(
		z.object({
			id: idSchema,
			name: z.string(),
			money: moneySchema,
			occurredAt: dateTimeSchema,
		}),
	),
});
export type PaymentGroupDetail = z.infer<typeof paymentGroupDetailSchema>;
