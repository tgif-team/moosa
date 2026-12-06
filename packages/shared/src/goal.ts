import { z } from "zod";
import { dateSchema, idSchema, moneySchema } from "./common";

const limit = z.object({
	type: z.literal("limit"),
	originalWords: z.string().min(1),
	subject: z.string().min(1),
	cap: moneySchema,
	period: z.enum(["day", "week", "month"]),
	// #240/#249: what the user usually spent per period when Moosa sized the
	// limit, and the cut they asked for ("15 000 less a week"); both optional.
	usual: moneySchema.optional(),
	cut: moneySchema.optional(),
});

const swap = z.object({
	type: z.literal("swap"),
	originalWords: z.string().min(1),
	situation: z.string().min(1),
	avoid: z.string().min(1),
	prefer: z.string().min(1),
});

const saveToward = z.object({
	type: z.literal("save_toward"),
	originalWords: z.string().min(1),
	target: moneySchema,
	by: dateSchema,
	every: z.enum(["week", "month"]).optional(),
	until: dateSchema.optional(),
});

export const createGoalSchema = z.discriminatedUnion("type", [
	limit,
	swap,
	saveToward,
]);

export type CreateGoal = z.infer<typeof createGoalSchema>;

export const goalSchema = z.discriminatedUnion("type", [
	limit.extend({ id: idSchema }),
	swap.extend({ id: idSchema }),
	saveToward.extend({ id: idSchema }),
]);

export type Goal = z.infer<typeof goalSchema>;

export const goalInputSchema = z.object({
	text: z.string().trim().min(1).max(1000),
});

export type GoalInput = z.infer<typeof goalInputSchema>;

export const goalDraftsSchema = z.object({
	goals: z.array(createGoalSchema).min(1).max(3),
});

export type GoalDrafts = z.infer<typeof goalDraftsSchema>;

const PURPOSE_MAX = 40;
// Quotes around the whole line only: "“Anna” and “Bob”" keeps its quotes.
const DOUBLE_WRAP = /^["“”„«»]([^"“”„«»]*)["“”„«»]$/u;
const SINGLE_WRAP = /^[‘'‚]([^‘’'‚]*)[’']$/u;
const TRAILING = /[\s.,;:!?…–—-]+$/u;
// A purpose that says nothing more than "saving".
const GENERIC = new Set(
	[
		"save",
		"saving",
		"savings",
		"save money",
		"saving goal",
		"savings goal",
	].map((s) => s.replace(/\s/g, "")),
);
const sameText = (text: string) =>
	text.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * A saving goal's purpose, from its short line, to show next to the amount
 * line (#227). Tidied, cut to about 40 characters, and null when it is empty
 * or only repeats something already shown (`shown`).
 */
export function goalPurpose(
	words: string | undefined,
	...shown: string[]
): string | null {
	let text = (words ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
	for (let was = ""; was !== text; ) {
		was = text;
		text = text.replace(DOUBLE_WRAP, "$1").replace(SINGLE_WRAP, "$1").trim();
	}
	// A lone double quote has no partner to pair with: drop it.
	if (text.match(/["“”„«»]/gu)?.length === 1)
		text = text.replace(/["“”„«»]/u, "").trim();
	text = text
		.replace(/^[-–—•*\s]+/u, "")
		.replace(TRAILING, "")
		.replace(/[“„‚]|"(?=\S)/gu, "‘")
		.replace(/[”"]/gu, "’");
	const key = sameText(text);
	if (!key || GENERIC.has(key) || shown.some((s) => sameText(s) === key))
		return null;
	const chars = Array.from(text);
	if (chars.length <= PURPOSE_MAX) return text;
	const head = chars.slice(0, PURPOSE_MAX + 1).join("");
	const space = head.lastIndexOf(" ");
	const cut =
		space > PURPOSE_MAX / 2
			? head.slice(0, space)
			: chars.slice(0, PURPOSE_MAX).join("");
	return `${cut.replace(TRAILING, "")}…`;
}
