import type { PauseAlignment } from "@moosa/shared";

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
};

export type PauseLlmOutput = { alignment: PauseAlignment; question: string };

export type PauseQuestionGenerator = (
	input: PauseLlmInput,
	signal: AbortSignal,
) => Promise<PauseLlmOutput | null>;

/**
 * NO-OP STUB. The team's Mistral client (issue #7) is not on main yet.
 * Returning null makes the deterministic rules answer every pause.
 * TODO(#7): call the shared LLM client here with the tone rules from
 * docs/PRD.md (calm, never shaming, the decision is the user's, no
 * diet/calorie/body talk, English, one question, max ~200 characters).
 */
export const generatePauseQuestion: PauseQuestionGenerator = async () => null;
