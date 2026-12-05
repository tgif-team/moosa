import type { PauseAlignment } from "@moosa/shared";
import { numbersIn } from "../review/insight";
import {
	generatePauseQuestion,
	type PauseLlmInput,
	type PauseQuestionGenerator,
} from "./llm";
import { keptLine, type Room, roomLine } from "./room";
import { type PauseCategory, type PauseInput, rulesQuestion } from "./rules";

export const LLM_TIMEOUT_MS = 6000;

export type PauseQuestion = {
	category: PauseCategory;
	alignment: PauseAlignment;
	question: string;
	goalWords: string | null;
	source: "rules" | "llm";
	roomLine?: string | null;
	keptLine?: string | null;
};

const ALIGNMENTS = new Set(["aligned", "neutral", "off_goal"]);
// Belt and braces on LLM copy: anything shaming or about bodies falls back.
const BANNED =
	/\b(calorie|calories|diet|weight|fat|kilo|kg|lazy|ashamed|shame|guilty|stupid|waste of money|healthy|unhealthy|junk|body)\b/i;
const MAX_SENTENCES = 2;

/**
 * LLM copy is used only if it is a short, plain-English question with no
 * banned word and no number the model was not given.
 */
const usable = (q: unknown, input: PauseLlmInput): q is string => {
	if (typeof q !== "string") return false;
	const text = q.replace(/\s+/g, " ").trim();
	if (text.length < 10 || text.length > 280 || BANNED.test(text)) return false;
	if (!text.includes("?")) return false;
	if (/[^\x20-\x7E‘’“”–—]/.test(text) || /[*#_`<>{}[\]]/.test(text))
		return false;
	if (text.split(/(?<=[.!?])\s+/).filter(Boolean).length > MAX_SENTENCES)
		return false;
	const allowed = new Set(numbersIn(JSON.stringify(input)));
	return numbersIn(text).every((n) => allowed.has(n));
};

/**
 * Rules first, then the LLM gets one short try to phrase it better.
 * Timeout, error, null or unusable output all fall back to the rules silently.
 * When the rules matched a goal, their alignment stands; the LLM may only
 * reword the question. When the rules say neutral, the LLM may classify.
 */
export async function buildPauseQuestion(
	input: PauseInput & {
		total: PauseLlmInput["total"];
		knownHabits?: string[];
		room?: Room | null;
	},
	opts: {
		llm?: PauseQuestionGenerator;
		timeoutMs?: number;
		/** The user's "Let the AI read your purchase details"; off keeps the rules. */
		ai?: boolean;
	} = {},
): Promise<PauseQuestion> {
	const rules = rulesQuestion(input);
	const fallback: PauseQuestion = {
		category: rules.category,
		alignment: rules.alignment,
		question: rules.question,
		goalWords: rules.goalWords,
		source: "rules",
		roomLine: input.room ? roomLine(input.room) : null,
		keptLine: input.room ? keptLine(input.room) : null,
	};
	if (opts.ai === false) return fallback;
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
		...(input.knownHabits?.length ? { knownHabits: input.knownHabits } : {}),
		...(input.day ? { day: input.day } : {}),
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
		if (
			!out ||
			!usable(out.question, llmInput) ||
			!ALIGNMENTS.has(out.alignment)
		)
			return fallback;
		const alignment =
			rules.alignment === "neutral" ? out.alignment : rules.alignment;
		return {
			...fallback,
			alignment,
			question: out.question.replace(/\s+/g, " ").trim(),
			source: "llm",
		};
	} catch {
		return fallback;
	} finally {
		clearTimeout(timer);
	}
}

export async function withTimeout<T>(
	p: Promise<T>,
	ms: number,
): Promise<T | null> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			p,
			new Promise<null>((resolve) => {
				timer = setTimeout(() => resolve(null), ms);
			}),
		]);
	} catch {
		return null;
	} finally {
		clearTimeout(timer);
	}
}
