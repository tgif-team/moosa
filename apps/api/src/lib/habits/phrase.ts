// Habits the AI noticed (#46), step 2: the AI picks the most useful facts and
// says them in a friendlier way. Its words are guarded; anything off falls
// back to the facts' own rule-phrased text.
import { NOTICED_HABIT_LIMITS, type NoticedHabitKind } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { BANNED_WORDS, numbersIn } from "../review/insight";
import type { HabitFact } from "./facts";

export type PhrasedHabit = {
	key: string;
	kind: NoticedHabitKind;
	text: string;
	evidence: string;
};

/** The facts the AI chooses from. */
const CHOICES = 8;

export const habitsReplySchema = z.object({
	items: z.array(
		z.object({ key: z.string(), text: z.string(), evidence: z.string() }),
	),
});
type HabitsReply = z.infer<typeof habitsReplySchema>;

export const HABITS_TASK = [
	"Moosa has looked at the user's past purchases and found the facts in `facts`. Pick the 3 or 4 most useful ones and say each as a short habit the user can confirm.",
	"Prefer facts about the user's goals (`goals`, in their own words), then the most telling ones. Pick each fact at most once and return its `key` unchanged.",
	`text: English, second person, one plain sentence of at most ${NOTICED_HABIT_LIMITS.textChars} characters, e.g. "Sundays are your biggest food delivery day."`,
	`evidence: at most ${NOTICED_HABIT_LIMITS.evidenceChars} characters, from the fact's evidence, e.g. "9 of your 12 food delivery purchases were on a Sunday".`,
	"Use only numbers that appear in that fact, written the same way. Add no new facts.",
	"The purchases have dates but no times: never mention a time of day (no morning, afternoon, evening, night, lunch or dinner).",
	"Friendly and neutral, never judging. Do not comment on food quality, health, calories, weight or bodies.",
].join("\n");

/** Time-of-day words: bank and statement rows only have a date. */
const TIME_WORDS = new Set([
	"morning",
	"mornings",
	"afternoon",
	"afternoons",
	"evening",
	"evenings",
	"night",
	"nights",
	"nightly",
	"tonight",
	"overnight",
	"midnight",
	"noon",
	"midday",
	"am",
	"pm",
	"clock",
	"hour",
	"hours",
	"breakfast",
	"brunch",
	"lunch",
	"lunchtime",
	"dinner",
	"dinnertime",
	"bedtime",
]);
const BANNED = new Set(BANNED_WORDS);

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** Why a phrased habit can't be shown, or null when it can. */
export function habitProblem(
	item: { text: string; evidence: string },
	fact: HabitFact,
): string | null {
	const text = tidy(item.text);
	const evidence = tidy(item.evidence);
	if (!text || !evidence) return "empty";
	if (text.length > NOTICED_HABIT_LIMITS.textChars) return "text too long";
	if (evidence.length > NOTICED_HABIT_LIMITS.evidenceChars)
		return "evidence too long";
	const both = `${text} ${evidence}`;
	// Latin letters (accents allowed for shop names), digits, plain punctuation.
	if (/[^\p{Script=Latin}\d .,!?'’‘"“”%&()/:;+–—-]/u.test(both))
		return "not plain text";
	if (!/\byou(r|'re|’re)?\b/i.test(text)) return "not second person";
	const words = both.toLowerCase().match(/\p{L}+/gu) ?? [];
	const timeWord = words.find((w) => TIME_WORDS.has(w));
	if (timeWord) return `time of day: ${timeWord}`;
	const banned = words.find((w) => BANNED.has(w));
	if (banned) return `banned word: ${banned}`;
	const allowed = new Set(numbersIn(`${fact.text} ${fact.evidence}`));
	const invented = numbersIn(both).find((n) => !allowed.has(n));
	if (invented !== undefined) return `number not in the fact: ${invented}`;
	return null;
}

const ruleHabit = (f: HabitFact): PhrasedHabit => ({
	key: f.key,
	kind: f.kind,
	text: f.text,
	evidence: f.evidence,
});

/** The AI's picks that pass every guard, in its order, without repeats. */
export function guardHabits(
	reply: HabitsReply | null,
	facts: HabitFact[],
): PhrasedHabit[] {
	const byKey = new Map(facts.map((f) => [f.key, f]));
	const out: PhrasedHabit[] = [];
	for (const item of reply?.items ?? []) {
		const fact = byKey.get(item.key);
		if (!fact || out.some((o) => o.key === item.key)) continue;
		if (habitProblem(item, fact)) continue;
		out.push({
			key: fact.key,
			kind: fact.kind,
			text: tidy(item.text),
			evidence: tidy(item.evidence),
		});
		if (out.length === NOTICED_HABIT_LIMITS.maxItems) break;
	}
	return out;
}

export type HabitAsker = (
	input: Record<string, unknown>,
) => Promise<HabitsReply | null>;

export const makeHabitAsker =
	(deps: SeamDeps = {}): HabitAsker =>
	(input) =>
		askOrNull({ task: HABITS_TASK, input, schema: habitsReplySchema }, deps);

/**
 * Up to four habits from `facts` (most telling first). The AI's wording when
 * enough of it passes the guards, otherwise the rule-phrased facts.
 */
export async function phraseHabits(
	facts: HabitFact[],
	goals: string[],
	ask: HabitAsker = makeHabitAsker(),
): Promise<{ items: PhrasedHabit[]; source: "llm" | "rules" }> {
	const choices = facts.slice(0, CHOICES);
	const rules = {
		items: choices.slice(0, NOTICED_HABIT_LIMITS.maxItems).map(ruleHabit),
		source: "rules" as const,
	};
	if (!choices.length) return { items: [], source: "rules" };
	const reply = await ask({
		goals,
		facts: choices.map(({ key, kind, text, evidence }) => ({
			key,
			kind,
			text,
			evidence,
		})),
	}).catch(() => null);
	const items = guardHabits(reply, choices);
	return items.length >= Math.min(3, choices.length)
		? { items, source: "llm" }
		: rules;
}
