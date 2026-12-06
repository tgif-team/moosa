import { z } from "zod";
import { dateSchema, dateTimeSchema, idSchema, moneySchema } from "./common";

// The question deck (#265): older purchases Moosa would like to understand,
// taught from Money at any age without rewriting a settled day's score (#258).

/** At most this many older purchases join the deck. */
export const OLDER_MAX = 12;
/** How far back the deck looks for older purchases, in days. */
export const OLDER_DAYS = 90;

export const olderPurchaseSchema = z.object({
	transactionId: idSchema,
	/** The shop or the person, as the user sees it (names stay on the phone). */
	merchant: z.string(),
	amount: moneySchema,
	date: dateSchema,
	/** Local "HH:MM"; null when only the date is known. */
	time: z.string().nullable(),
	occurredAt: dateTimeSchema,
	/** The category in words, when known. */
	category: z.string().nullable(),
	/** Why it is asked: "Looks like your long Tuesdays"; null for a big one. */
	reason: z.string().nullable(),
});
export type OlderPurchase = z.infer<typeof olderPurchaseSchema>;

export const olderPurchasesSchema = z.object({
	purchases: z.array(olderPurchaseSchema).max(OLDER_MAX),
});
export type OlderPurchases = z.infer<typeof olderPurchasesSchema>;
