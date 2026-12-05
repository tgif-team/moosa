import type { PauseAlignment } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import type { PauseDay } from "./rules";

/**
 * Minimal, structured data the LLM may see (PRD §9.2): no site URL beyond
 * the hostname, no page title, no account data, no raw history.
 */
export type PauseLlmInput = {
	site: string;
	category: string;
	itemNames: string[];
	total: { amount: string; currency: string } | null;
	goals: { type: "limit" | "swap" | "save_toward"; words: string }[];
	rules: { alignment: PauseAlignment; goalWords: string | null };
	similarPauses: { count: number; left: number; continued: number };
	/** Habits the user confirmed in onboarding (#46), if any. */
	knownHabits?: string[];
	day?: PauseDay;
};

export type PauseLlmOutput = { alignment: PauseAlignment; question: string };

export type PauseQuestionGenerator = (
	input: PauseLlmInput,
	signal: AbortSignal,
) => Promise<PauseLlmOutput | null>;

export const pauseQuestionSchema = z.object({
	alignment: z.enum(["aligned", "neutral", "off_goal"]),
	question: z.string(),
});

export const PAUSE_TASK = [
	"Write the one question Moosa shows at checkout, just before the user pays.",
	"Input: the shop's hostname, a rough category, up to 5 item names, the total, the user's goals in their own words, the rules engine's verdict (alignment and the goal words it matched) and how earlier similar pauses ended.",
	'alignment: "aligned" if the purchase fits or moves a goal forward, "off_goal" if it works against a goal, "neutral" otherwise. If rules.alignment is not "neutral", return exactly rules.alignment.',
	"question: English, short and straight to the point: at most 2 short sentences and under 110 characters, ending with a question mark. No filler, no preamble, no restating the item or the total. Calm and friendly; the decision is the user's, so never tell them to stop or not to buy.",
	"The UI already shows a tag saying whether the purchase fits a goal, so never restate that it fits or does not fit, and never repeat the goal name in an aligned question.",
	'If aligned: one short cheer, then one friendly commitment question. Examples: "Nice pick. Will you stick with the habit?", "Good one. Ready to put the miles in?", "Love it. Will you make time for it this week?"',
	"If off_goal: quote the user's own goal words in double quotes when rules.goalWords is given, then ask if they want it now. Examples: 'You wanted \"less takeaway\". Do you want this right now?', 'You\\'re saving for \"Lisbon\". Can this wait, or is it worth it today?'",
	'If neutral: one light, curious check. Examples: "Do you want this right now?", "Quick pause. Is this what you need today?"',
	'If similarPauses.count is above 0 you may kindly mention how a past pause ended (e.g. "last time you chose to leave it"), never as blame.',
	"Do not comment on food quality, health, calories, weight or bodies. Do not mention any number except the total exactly as given.",
	"day, if present, says whether the user has had a long day or has a deadline within 48 hours; you may mention that neutrally and briefly, never to shame or pressure.",
	"knownHabits, if present, are habits the user confirmed about themselves; you may refer to one gently when it fits this purchase.",
].join("\n");

const PAUSE_TEMPERATURE = 0.7;

/** The real generator, on the shared client. Null means "use the rules". */
export function makePauseQuestionGenerator(
	deps: SeamDeps = {},
): PauseQuestionGenerator {
	return (input, signal) =>
		askOrNull(
			{
				task: PAUSE_TASK,
				input,
				schema: pauseQuestionSchema,
				temperature: PAUSE_TEMPERATURE,
			},
			deps,
			signal,
		);
}

export const generatePauseQuestion: PauseQuestionGenerator =
	makePauseQuestionGenerator();
