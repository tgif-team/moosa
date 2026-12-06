import { z } from "zod";
import {
	counterpartyAskSchema,
	counterpartyLabelSchema,
	directionSchema,
	NOTE_MAX,
} from "./money";

// "What was this?" and "Who's this?" (#235): one card that teaches Moosa
// about a shop, a person or a payment in. Moosa offers the few answers that
// fit, its best guess first, and the user's own words are enough on their own.

/** A shop (a business) or a private person, as the payee's name reads. */
export const teachSubjectSchema = z.enum(["shop", "person"]);
export type TeachSubject = z.infer<typeof teachSubjectSchema>;

/** An answer's id for "this served my goal": `goal:<goal id>`. */
export const GOAL_OPTION_PREFIX = "goal:";
export const goalOptionId = (goalId: string) =>
	`${GOAL_OPTION_PREFIX}${goalId}`;
export const goalOf = (optionId: string): string | null =>
	optionId.startsWith(GOAL_OPTION_PREFIX)
		? optionId.slice(GOAL_OPTION_PREFIX.length)
		: null;

/** One answer on the card: a category key, an income key or `goal:<id>`. */
export const teachOptionSchema = z.object({
	id: z.string().min(1).max(60),
	label: z.string().min(1),
});
export type TeachOption = z.infer<typeof teachOptionSchema>;

/** Moosa's best guess, pre-selected, and where it came from. */
export const teachGuessSchema = z.object({
	id: z.string().min(1).max(60),
	/** Short, in the user's language: "From the shop's name", "Same amount every month". */
	reason: z.string().min(1),
});
export type TeachGuess = z.infer<typeof teachGuessSchema>;

/** At most this many answers show at first; the rest wait behind "Something else". */
export const TEACH_SHOWN_MAX = 4;

/** One "what was this?" question, with the answers that fit it. */
export const teachAskSchema = counterpartyAskSchema.extend({
	subject: teachSubjectSchema,
	/** Shown first, the guess among them: at most TEACH_SHOWN_MAX. */
	options: z.array(teachOptionSchema).max(TEACH_SHOWN_MAX),
	/** Behind "Something else". */
	more: z.array(teachOptionSchema),
	guess: teachGuessSchema.nullable(),
	/** The answer already given, for changing it. */
	saved: counterpartyLabelSchema.nullable(),
	/**
	 * #234's seam: how this payment relates to recent purchases ("Your half of
	 * Friday's Uber?"). Null until split matching fills it.
	 */
	hint: z.string().nullable(),
	question: z.string().nullable(),
});
export type TeachAsk = z.infer<typeof teachAskSchema>;

/**
 * PUT /api/money/people/:key. An answer (`category`: an option's id), the
 * user's own words, or both. With words alone Moosa files them itself.
 */
export const teachAnswerSchema = z
	.object({
		direction: directionSchema,
		category: z.string().min(1).max(60).optional(),
		note: z.string().trim().max(NOTE_MAX).nullable().optional(),
	})
	.strict()
	.refine((b) => b.category !== undefined || Boolean(b.note?.trim()), {
		message: "Pick an answer or add a few words.",
	});
export type TeachAnswer = z.infer<typeof teachAnswerSchema>;

/** What the save did: the answer it was filed as, or null when only words were kept. */
export const teachSavedSchema = z.object({
	changed: z.number().int().min(0),
	filed: z
		.object({
			id: z.string(),
			label: z.string(),
			/** "you" when the user picked it, "moosa" when Moosa read the words. */
			by: z.enum(["you", "moosa"]),
		})
		.nullable(),
});
export type TeachSaved = z.infer<typeof teachSavedSchema>;
