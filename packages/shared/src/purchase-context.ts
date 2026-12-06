import { z } from "zod";
import { dateTimeSchema, idSchema, moneySchema } from "./common";

/**
 * Purchase context (#65): what was going on behind a purchase, in the
 * user's own quick answer. Code turns the kind into points
 * (docs/SCORE.md, "Purchase context"); the AI never sets points.
 *
 * - #65 asks on Today's "Before your score settles" card and on the
 *   transaction detail screen.
 * - #70 ("Ask Moosa") will write into the same table through the same
 *   logic, with `source: "chat"` (reserved here, not accepted by the route).
 * - #66's check-in mood is a future input to `rough_day`.
 */
export const PURCHASE_CONTEXT_KINDS = [
	"planned",
	"needed",
	"rough_day",
	"treat",
	"impulse",
] as const;

export const purchaseContextKindSchema = z.enum(PURCHASE_CONTEXT_KINDS);
export type PurchaseContextKind = z.infer<typeof purchaseContextKindSchema>;

export const PURCHASE_CONTEXT_LABELS: Record<PurchaseContextKind, string> = {
	planned: "Planned it",
	needed: "Needed it",
	rough_day: "Rough day",
	treat: "A treat, on purpose",
	impulse: "Just wanted it",
};

export const purchaseContextSourceSchema = z.enum([
	"card",
	"transaction",
	"chat",
	"later",
]);
export type PurchaseContextSource = z.infer<typeof purchaseContextSourceSchema>;

export const PURCHASE_CONTEXT_NOTE_MAX = 280;

/** A stored answer. `kind` is null when only a note was kept. */
export const purchaseContextSchema = z.object({
	kind: purchaseContextKindSchema.nullable(),
	note: z.string().nullable(),
	source: purchaseContextSourceSchema,
	decidedBy: z.enum(["user", "ai"]),
	updatedAt: dateTimeSchema,
	/** True when saved after the purchase's day settled (never moved its score). */
	late: z.boolean().optional(),
});
export type PurchaseContext = z.infer<typeof purchaseContextSchema>;

/**
 * PUT /api/transactions/:id/context. At least one of `kind` and `note`;
 * `note: null` (or empty) clears the note, and a row left with neither is
 * removed. With only a note, a kind the user picked earlier is kept;
 * otherwise, with the AI setting on, the AI picks the closest kind.
 */
export const putPurchaseContextSchema = z
	.object({
		kind: purchaseContextKindSchema.optional(),
		note: z
			.string()
			.trim()
			.max(PURCHASE_CONTEXT_NOTE_MAX)
			.nullable()
			.optional(),
		source: z.enum(["card", "transaction", "later"]).optional(),
	})
	.strict()
	.refine((b) => b.kind !== undefined || b.note !== undefined, {
		message: "Pick an answer or add a few words.",
	});
export type PutPurchaseContext = z.infer<typeof putPurchaseContextSchema>;

/** Why a purchase pulled its day down. */
export const askReasonSchema = z.enum(["off_goal", "late_night"]);
export type AskReason = z.infer<typeof askReasonSchema>;

/** A purchase that pulled a day down, which the review asks about. */
export const askAboutSchema = z.object({
	transactionId: idSchema,
	merchant: z.string().min(1),
	amount: moneySchema,
	/** The primary reason: `off_goal` when both hold (kept for older clients). */
	reason: askReasonSchema,
	/**
	 * #102: every reason that holds, primary first: `["off_goal",
	 * "late_night"]` for a late-night purchase against a goal. The server
	 * always sends it; optional so older payloads still parse.
	 */
	reasons: z.array(askReasonSchema).min(1).max(2).optional(),
	/**
	 * #145: the answer to offer first. "rough_day" when Moosa thinks the
	 * day may explain this purchase but is unsure (docs/SCORE.md
	 * "Hard-day purchases"). Absent otherwise.
	 */
	suggest: purchaseContextKindSchema.optional(),
	/**
	 * #235: where `suggest` came from: "hard_day" (#145) or "usual", the
	 * answer the user gave most for this kind of purchase before.
	 */
	suggestWhy: z.enum(["hard_day", "usual"]).optional(),
});
export type AskAbout = z.infer<typeof askAboutSchema>;

/**
 * At most this many purchases are asked about per day, in all (#102, D1):
 * the day's costliest penalised purchases ranked before any answer, so
 * answering one never brings in another.
 */
export const ASK_ABOUT_MAX = 3;
