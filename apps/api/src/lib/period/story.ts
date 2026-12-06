// The one sentence at the top of a period (#238, D9): written by the model
// from numbers and categories only (no names, no shops), guarded, and the
// rules' headline whenever the model is off, slow or invents something.
import type { Goal, PeriodStory, PeriodSummary } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { BANNED_WORDS, inventedNumber } from "../review/insight";
import { pickInsight } from "./insight";

export const STORY_TIMEOUT_MS = 4000;
const STORY_MAX_CHARS = 240;
const CACHE_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 500;

const TASK = [
	"Write ONE sentence (max 30 words) about this stretch of the user's money. It must be about the `focus`, and explain it with the context lines where they help.",
	"Lead with the most useful insight, not a list of numbers. Use at most two amounts.",
	"Use only numbers that appear in the input, written exactly the same way. If unsure, use no numbers.",
	"Never mention people, names or shops. Second person, plain words, no exclamation marks, no emoji.",
	'Return JSON {"sentence": "..."}.',
].join("\n");

const schema = z.object({ sentence: z.string().min(1) });

/** What the model may see: amounts in words, categories, context lines. */
export function storyInput(p: PeriodSummary, focus = p.why.headline) {
	const m = (x: { amount: string; currency: string }) =>
		formatMoney(Number(x.amount), x.currency);
	return {
		focus,
		period: p.label,
		spent: m(p.spent),
		usual: p.usual
			? { median: m(p.usual.range.median), against: p.usual.against }
			: null,
		categories: p.categories.slice(0, 4).map((c) => ({
			category: c.label,
			spent: m(c.spent),
			share: `${Math.round(c.share * 100)} %`,
			againstUsual: c.status,
		})),
		impulse: { count: p.impulse.rows.length, total: m(p.impulse.total) },
		moneyIn: m(p.in),
		context: [p.why.days, p.why.categories, p.why.impulse].filter(Boolean),
	};
}

export function guardStory(
	raw: string | null | undefined,
	input: unknown,
): string | null {
	const text = raw?.trim().replace(/\s+/g, " ");
	if (!text || text.length > STORY_MAX_CHARS) return null;
	if (text.includes("!")) return null;
	if ((text.match(/[.?](\s|$)/g) ?? []).length > 1) return null;
	if (inventedNumber(text, input) !== undefined) return null;
	const lower = text.toLowerCase();
	if (BANNED_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(lower)))
		return null;
	return text;
}

const cache = new Map<string, { at: number; story: PeriodStory }>();

const keyOf = (userId: string, p: PeriodSummary) =>
	[
		userId,
		p.from,
		p.to,
		p.spent.amount,
		p.purchases,
		p.impulse.rows.length,
		p.in.amount,
	].join("|");

export async function storyFor(
	userId: string,
	p: PeriodSummary,
	deps: SeamDeps = {},
	now = Date.now(),
	timeoutMs = STORY_TIMEOUT_MS,
	goals: Goal[] = [],
): Promise<PeriodStory> {
	// #267: one insight, and the action that goes with it.
	const insight = pickInsight(p, goals);
	const fallback: PeriodStory = {
		text: insight.text,
		source: "rules",
		action: insight.action,
	};
	if (p.purchases === 0) return fallback;
	const key = `${keyOf(userId, p)}|${insight.focus}`;
	const hit = cache.get(key);
	if (hit && now - hit.at < CACHE_MS) return hit.story;
	const input = storyInput(p, insight.focus);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<null>((resolve) => {
		timer = setTimeout(() => resolve(null), timeoutMs);
	});
	try {
		const out = await Promise.race([
			askOrNull({ task: TASK, input, schema, temperature: 0.3 }, deps).catch(
				() => null,
			),
			late,
		]);
		const text = guardStory(out?.sentence, input);
		if (!text) return fallback;
		const story: PeriodStory = { text, source: "llm", action: insight.action };
		if (cache.size >= CACHE_MAX)
			cache.delete(cache.keys().next().value as string);
		cache.set(key, { at: now, story });
		return story;
	} finally {
		clearTimeout(timer);
	}
}
