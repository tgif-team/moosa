import type { PauseAlignment } from "@moosa/shared";
import {
	generatePauseQuestion,
	type PauseLlmInput,
	type PauseQuestionGenerator,
} from "./llm";
import { type PauseCategory, type PauseInput, rulesQuestion } from "./rules";

export const LLM_TIMEOUT_MS = 2500;

export type PauseQuestion = {
	category: PauseCategory;
	alignment: PauseAlignment;
	question: string;
	goalWords: string | null;
	source: "rules" | "llm";
};

const ALIGNMENTS = new Set(["aligned", "neutral", "off_goal"]);
// Belt and braces on LLM copy: anything shaming or about bodies falls back.
const BANNED =
	/\b(calorie|calories|diet|weight|fat|kilo|kg|lazy|ashamed|shame|guilty|stupid|waste of money)\b/i;

const usable = (q: unknown): q is string =>
	typeof q === "string" &&
	q.trim().length >= 10 &&
	q.trim().length <= 280 &&
	!BANNED.test(q);

/**
 * Rules first, then the LLM gets one short try to phrase it better.
 * Timeout, error, null or unusable output all fall back to the rules silently.
 * When the rules matched a goal, their alignment stands; the LLM may only
 * reword the question. When the rules say neutral, the LLM may classify.
 */
export async function buildPauseQuestion(
	input: PauseInput & { total: PauseLlmInput["total"] },
	opts: { llm?: PauseQuestionGenerator; timeoutMs?: number } = {},
): Promise<PauseQuestion> {
	const rules = rulesQuestion(input);
	const fallback: PauseQuestion = {
		category: rules.category,
		alignment: rules.alignment,
		question: rules.question,
		goalWords: rules.goalWords,
		source: "rules",
	};
	const llm = opts.llm ?? generatePauseQuestion;
	const llmInput: PauseLlmInput = {
		site: input.site,
		category: rules.category,
		itemNames: input.itemNames.slice(0, 5).map((n) => n.slice(0, 80)),
		total: input.total,
		goals: input.goals.map((g) => ({ type: g.type, words: g.originalWords })),
		rules: { alignment: rules.alignment, goalWords: rules.goalWords },
		similarPauses: {
			count: rules.similar.length,
			left: rules.similar.filter((h) => h.decision === "left").length,
			continued: rules.similar.filter((h) => h.decision === "continued").length,
		},
	};
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const out = await Promise.race([
			llm(llmInput, controller.signal),
			new Promise<null>((resolve) => {
				timer = setTimeout(() => {
					controller.abort();
					resolve(null);
				}, opts.timeoutMs ?? LLM_TIMEOUT_MS);
			}),
		]);
		if (!out || !usable(out.question) || !ALIGNMENTS.has(out.alignment))
			return fallback;
		const alignment =
			rules.alignment === "neutral" ? out.alignment : rules.alignment;
		return {
			...fallback,
			alignment,
			question: out.question.trim(),
			source: "llm",
		};
	} catch {
		return fallback;
	} finally {
		clearTimeout(timer);
	}
}
