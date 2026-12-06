import { z } from "zod";
import { dateSchema, idSchema } from "./common";

/**
 * Moosa's step, answered (#266): "I'll try it" or "Not for me" (with why),
 * and the next day's follow-up. Docs: docs/CONSENT.md.
 */
export const commitmentReasons = [
	"already_do",
	"not_realistic",
	"not_my_days",
	"other",
] as const;
export const commitmentReasonSchema = z.enum(commitmentReasons);
export type CommitmentReason = z.infer<typeof commitmentReasonSchema>;

/** The one-tap reasons, in Moosa's words. */
export const COMMITMENT_REASON_LABELS: Record<CommitmentReason, string> = {
	already_do: "I already do this",
	not_realistic: "Not realistic for me",
	not_my_days: "Doesn't fit my days",
	other: "Something else",
};

export const answerCommitmentSchema = z.discriminatedUnion("answer", [
	z.object({
		answer: z.literal("try"),
		sourceDate: dateSchema,
		text: z.string().trim().min(1).max(300),
	}),
	z.object({
		answer: z.literal("not_for_me"),
		sourceDate: dateSchema,
		text: z.string().trim().min(1).max(300),
		reason: commitmentReasonSchema.optional(),
	}),
]);
export type AnswerCommitment = z.infer<typeof answerCommitmentSchema>;

export const commitmentSaidSchema = z.object({
	said: z.enum(["yes", "not_this_time"]),
});

export const followupSchema = z.object({
	id: idSchema,
	/** "Yesterday you said you'd let KFC wait a day. You did: +6 on Spending rhythm." */
	text: z.string().min(1),
	outcome: z.enum(["kept", "missed", "unclear"]),
	/** The data couldn't tell: ask "Did you?" with two taps. */
	ask: z.boolean(),
	/** Points the part gained, when it was kept and the part moved up. */
	gain: z.number().int().nullable(),
});
export type Followup = z.infer<typeof followupSchema>;

export const commitmentStateSchema = z.object({
	/** The reviewed day the step on screen came from. */
	date: dateSchema,
	/** What the user said about this day's step, if anything. */
	answer: z.enum(["try", "not_for_me"]).nullable(),
	/** Moosa learned this kind of step isn't for the user: don't offer it. */
	skip: z.boolean(),
	/** The step the user ticked the day before, checked against this day. */
	followup: followupSchema.nullable(),
});
export type CommitmentState = z.infer<typeof commitmentStateSchema>;

export const commitmentQuerySchema = z.object({ date: dateSchema });

/** The evening reminder's push type (#266). */
export const COMMITMENT_PUSH_TYPE = "commitment";
