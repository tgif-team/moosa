import {
	categoryWords,
	type WeekGoal,
	type WeekSummary,
	type WeekTrend,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { WEEKDAY_NAMES, weekdayIndex } from "../score/util";
import { BANNED_WORDS, type GuardResult, inventedNumber } from "./insight";
import type { WeekNumbers } from "./weekly";

/**
 * The week's two sentences: a deterministic rule version, and an optional
 * model rewrite that is guarded before it replaces it. No database imports.
 */

export type WeekLlmInput = {
	complete: boolean;
	average: number;
	scoredDays: number;
	trend: WeekTrend | null;
	bestDay: { weekday: string; score: number } | null;
	// No ids and no dates, so their digits cannot pass the number check.
	goals: WeekLlmGoal[];
	draft: string;
};

/** A goal as the model sees it: no id, and no date (save_toward's `by`). */
export type WeekLlmGoal =
	| Omit<Extract<WeekGoal, { kind: "limit_week" }>, "goalId">
	| Omit<Extract<WeekGoal, { kind: "limit_month" }>, "goalId">
	| Omit<Extract<WeekGoal, { kind: "limit_day" }>, "goalId">
	| Omit<Extract<WeekGoal, { kind: "swap" }>, "goalId">
	| Omit<Extract<WeekGoal, { kind: "save_toward" }>, "goalId" | "by">;

function llmGoal(g: WeekGoal): WeekLlmGoal {
	const { goalId: _id, ...rest } = g;
	if (rest.kind === "save_toward") {
		const { by: _by, ...noDate } = rest;
		return noDate;
	}
	return rest;
}

/** Returns the reworded sentences, or null to keep the rules'. */
export type WeekLlm = (
	input: WeekLlmInput,
	signal: AbortSignal,
) => Promise<string | null>;

export const WEEK_SENTENCES_TIMEOUT_MS = 3000;
const MAX_CHARS = 300;
const MAX_SENTENCES = 2;

const weekSentencesSchema = z.object({ sentences: z.string() });

export const WEEK_SENTENCES_TASK = [
	"Write the short summary under the user's weekly money check-in.",
	"Input: the week's numbers only (average score, trend against the last three weeks, best day, goal outcomes) and draft, the rules' own wording.",
	"sentences: English, plain text. Rewrite draft as at most two friendly sentences, from the input only, at most 300 characters in total.",
	"Calm and never shaming; the choice is the user's. A slipped goal is information, with the option to adjust it, never a fault.",
	"Use only numbers that appear in the input, written the same way. If unsure, use no numbers.",
	"When the input has a trend, the first sentence keeps it (above, under or level with the last three weeks): the screen shows it nowhere else.",
	'Do not add a "try tomorrow" step.',
].join("\n");

export function makeWeekLlm(deps: SeamDeps = {}): WeekLlm {
	return async (input, signal) =>
		(
			await askOrNull(
				{ task: WEEK_SENTENCES_TASK, input, schema: weekSentencesSchema },
				deps,
				signal,
			)
		)?.sentences ?? null;
}

const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function firstSentence(n: WeekNumbers, average: number): string {
	const soFar = n.complete ? "" : " so far";
	const head = `Your week${soFar} averaged ${average}`;
	const t = n.trend;
	if (!t) return `${head}.`;
	if (t.direction === "level")
		return `${head}, level with your last three weeks.`;
	if (t.delta > 0)
		return `${head}, ${t.delta} points above your last three weeks.`;
	return `${head}, ${Math.abs(t.delta)} points under your last three weeks.`;
}

function secondSentence(n: WeekNumbers): string | null {
	const slipped = n.goals.filter((g) => g.outcome === "slipped");
	let worst: Extract<WeekGoal, { kind: "limit_week" }> | null = null;
	for (const g of slipped)
		if (g.kind === "limit_week" && Number(g.over.amount) > 0)
			if (!worst || Number(g.over.amount) > Number(worst.over.amount))
				worst = g;
	if (worst)
		return `${upperFirst(categoryWords(worst.subject))} went over by ${formatMoney(Number(worst.over.amount), worst.over.currency)}.`;
	const other = slipped[0];
	if (other)
		return `${upperFirst(other.label.trim().replace(/[.!?]+$/, ""))} slipped${n.complete ? "" : " so far"}, and you can adjust it if it no longer fits.`;
	if (n.bestDay)
		return `${WEEKDAY_NAMES[weekdayIndex(n.bestDay.date)]} was your best day at ${n.bestDay.score}.`;
	return null;
}

export function ruleSentences(n: WeekNumbers): string {
	if (n.average === null)
		return "Moosa is still learning your week, so there is no score to sum up yet.";
	const second = secondSentence(n);
	const first = firstSentence(n, n.average);
	return second ? `${first} ${second}` : first;
}

export function guardWeekSentences(
	raw: string | null | undefined,
	input: WeekLlmInput,
): GuardResult {
	if (!raw) return { ok: false, why: "empty" };
	const text = raw.replace(/\s+/g, " ").trim();
	if (!text) return { ok: false, why: "empty" };
	if (text.length > MAX_CHARS) return { ok: false, why: "too long" };
	if (/[^\x20-\x7E‘’“”–—×]/.test(text))
		return { ok: false, why: "not plain English" };
	if (/[*#_`<>{}[\]]/.test(text)) return { ok: false, why: "markup" };
	const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
	if (sentences.length > MAX_SENTENCES)
		return { ok: false, why: "too many sentences" };
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	const banned = BANNED_WORDS.find((w) => words.has(w));
	if (banned) return { ok: false, why: `banned word: ${banned}` };
	const invented = inventedNumber(text, input);
	if (invented !== undefined)
		return { ok: false, why: `number not in the week: ${invented}` };
	return { ok: true, text };
}

export async function composeWeekSentences(
	n: WeekNumbers,
	opts: { ai: boolean; llm?: WeekLlm; timeoutMs?: number },
): Promise<WeekSummary["sentences"]> {
	const draft = ruleSentences(n);
	const fallback: WeekSummary["sentences"] = { text: draft, source: "rules" };
	if (!opts.ai || n.average === null) return fallback;
	const input: WeekLlmInput = {
		complete: n.complete,
		average: n.average,
		scoredDays: n.scoredDays,
		trend: n.trend,
		bestDay: n.bestDay
			? {
					weekday: WEEKDAY_NAMES[weekdayIndex(n.bestDay.date)],
					score: n.bestDay.score,
				}
			: null,
		goals: n.goals.map(llmGoal),
		draft,
	};
	const llm = opts.llm ?? makeWeekLlm();
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => {
			controller.abort();
			resolve(null);
		}, opts.timeoutMs ?? WEEK_SENTENCES_TIMEOUT_MS);
	});
	try {
		const raw = await Promise.race([
			llm(input, controller.signal).catch(() => null),
			timeout,
		]);
		const guarded = guardWeekSentences(raw, input);
		return guarded.ok ? { text: guarded.text, source: "llm" } : fallback;
	} finally {
		clearTimeout(timer);
	}
}
