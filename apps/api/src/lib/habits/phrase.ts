// Habits the AI noticed (#46), step 2: the AI picks the most useful facts and
// says them in a friendlier way. Its words are guarded; anything off falls
// back to the facts' own rule-phrased text. When the user lets the AI read
// their purchase details (the default), it also sees the purchases and may
// propose new patterns, each with a claim that code recounts (./claims.ts).
// When they don't, the AI is not asked at all.
import {
	type Goal,
	NOTICED_HABIT_LIMITS,
	type NoticedHabitKind,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { BANNED_WORDS, numbersIn } from "../review/insight";
import {
	checkClaim,
	claimSchema,
	claimWordingProblem,
	type PurchaseList,
	purchaseList,
	purchasesInput,
	subjectProblem,
} from "./claims";
import {
	enoughHistory,
	findFacts,
	type HabitFact,
	type HabitRow,
} from "./facts";

export type PhrasedHabit = {
	key: string;
	kind: NoticedHabitKind;
	text: string;
	evidence: string;
};

/** The facts the AI chooses from. */
const CHOICES = 8;
/** New patterns kept at most, so the rule facts still get a say. */
const MAX_PATTERNS = 2;

export const habitsReplySchema = z.object({
	items: z.array(
		z.object({
			key: z.string(),
			text: z.string(),
			evidence: z.string(),
			claim: claimSchema.nullable(),
		}),
	),
});
type ReplyItem = {
	key: string;
	text: string;
	evidence: string;
	claim?: unknown;
};
type HabitsReply = { items: ReplyItem[] };

const PICK = [
	"Moosa has looked at the user's past purchases and found the facts in `facts`. Pick the 3 or 4 most useful ones and say each as a short habit the user can confirm.",
	"Prefer facts about the user's goals (`goals`, in their own words), then the most telling ones. Pick each fact at most once and return its `key` unchanged, with claim null.",
	`text: English, second person, one plain sentence of at most ${NOTICED_HABIT_LIMITS.textChars} characters, e.g. "Sundays are your biggest food delivery day."`,
	`evidence: at most ${NOTICED_HABIT_LIMITS.evidenceChars} characters, from the fact's evidence, e.g. "9 of your 12 food delivery purchases were on a Sunday".`,
	"Use only numbers that appear in that fact, written the same way.",
];
const STYLE = [
	"The purchases have dates but no times: never mention a time of day (no morning, afternoon, evening, night, lunch or dinner).",
	"Friendly and neutral, never judging. Do not comment on food quality, health, calories, weight or bodies.",
];

/** Facts only: the AI words them and adds nothing. */
export const HABITS_TASK = [...PICK, "Add no new facts.", ...STYLE].join("\n");

/** Facts plus the purchases: the AI may also propose checked patterns. */
export const HABITS_WITH_PURCHASES_TASK = [
	...PICK,
	"`purchases` lists the user's purchases, newest first, one array per purchase in the order of `purchases.columns`: local date (no time), weekday, merchant (null when unknown), category, amount in `purchases.currency`, fixed (1 for bills such as rent).",
	`You may also propose up to ${MAX_PATTERNS} new patterns the facts miss, for example a shop they go back to on one weekday, or one shop taking most of a category. Set key to "new" and give a claim Moosa can recount:`,
	'claim.match: the purchases the habit is about: merchant exactly as in the list, category key as in the list, weekday as "mon" to "sun", and null for each one not used (at least one set).',
	"claim.among: null for a plain count, or the wider group it is a share of: the same fields as match with at least one of them set back to null.",
	"claim.days: the period, the last N days up to purchases.newest (at least 7). claim.count: how many purchases with fixed 0 in that period match claim.match. claim.outOf: how many of them match claim.among (null when among is null).",
	"Moosa recounts every claim, drops any that doesn't hold, and writes a new pattern's evidence itself, so leave it empty.",
	"A new pattern's text must name what claim.match names (the weekday, the shop, the category's label from purchases.categoryLabels). Prefer no numbers in it.",
	`In a new pattern's text, don't use every, each, always, usually, never or only. Say "all" only when claim.count equals claim.outOf, and "most" only when claim.count is more than half of claim.outOf.`,
	"Never name a person, and never repeat a fact as a new pattern.",
	...STYLE,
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
	return (
		wordingProblem(item, new Set(numbersIn(`${fact.text} ${fact.evidence}`))) ??
		subjectProblem(tidy(item.text), fact.subject)
	);
}

/** The guards every habit's words pass, with the numbers it may use. */
export function wordingProblem(
	item: { text: string; evidence: string },
	allowed: Set<string>,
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

/**
 * A new pattern the AI proposed, if its claim holds when recounted and its
 * words say that claim. The evidence is written from the recount.
 */
export function guardPattern(
	item: ReplyItem,
	list: PurchaseList,
): PhrasedHabit | null {
	if (item.claim === null || item.claim === undefined) return null;
	const checked = checkClaim(item.claim, list);
	if (!checked.ok) return null;
	const { claim } = checked;
	const text = tidy(item.text);
	const phrased = { text, evidence: claim.evidence };
	if (wordingProblem(phrased, new Set(claim.numbers))) return null;
	if (claimWordingProblem(text, claim)) return null;
	return { key: claim.key, kind: claim.kind, ...phrased };
}

/** The AI's picks that pass every guard, in its order, without repeats. */
export function guardHabits(
	reply: HabitsReply | null,
	facts: HabitFact[],
	list: PurchaseList | null = null,
	exclude: ReadonlySet<string> = new Set(),
): PhrasedHabit[] {
	const byKey = new Map(facts.map((f) => [f.key, f]));
	const out: PhrasedHabit[] = [];
	for (const item of reply?.items ?? []) {
		const patterns = out.filter((o) => o.key.startsWith("ai:")).length;
		const fact = byKey.get(item.key);
		let habit: PhrasedHabit | null = null;
		if (fact) {
			if (!habitProblem(item, fact))
				habit = {
					key: fact.key,
					kind: fact.kind,
					text: tidy(item.text),
					evidence: tidy(item.evidence),
				};
		} else if (list && patterns < MAX_PATTERNS) {
			habit = guardPattern(item, list);
		}
		if (!habit || exclude.has(habit.key)) continue;
		if (out.some((o) => o.key === habit.key || o.text === habit.text)) continue;
		out.push(habit);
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
		askOrNull(
			{
				task: "purchases" in input ? HABITS_WITH_PURCHASES_TASK : HABITS_TASK,
				input,
				schema: habitsReplySchema,
			},
			deps,
		);

type Phrased = { items: PhrasedHabit[]; source: "llm" | "rules" };

/** The facts' own rule wording, most telling first. Nothing goes to the AI. */
export const ruleHabits = (facts: HabitFact[]): Phrased => ({
	items: facts.slice(0, NOTICED_HABIT_LIMITS.maxItems).map(ruleHabit),
	source: "rules",
});

/**
 * Up to four habits from `facts` (most telling first). The AI's wording when
 * enough of it passes the guards, otherwise the rule-phrased facts. With
 * `purchases`, the AI also sees them and may add checked patterns.
 */
export async function phraseHabits(
	facts: HabitFact[],
	goals: string[],
	ask: HabitAsker = makeHabitAsker(),
	{
		purchases = null,
		exclude = new Set(),
	}: { purchases?: PurchaseList | null; exclude?: ReadonlySet<string> } = {},
): Promise<Phrased> {
	const choices = facts.slice(0, CHOICES);
	const rules = ruleHabits(choices);
	if (!choices.length && !purchases) return rules;
	const reply = await ask({
		goals,
		facts: choices.map(({ key, kind, text, evidence }) => ({
			key,
			kind,
			text,
			evidence,
		})),
		...(purchases ? { purchases: purchasesInput(purchases) } : {}),
	}).catch(() => null);
	const items = guardHabits(reply, choices, purchases, exclude);
	return items.length > 0 && items.length >= Math.min(3, choices.length)
		? { items, source: "llm" }
		: rules;
}

/**
 * The habits to suggest from the user's history. `ai` is the user's
 * "Let the AI read your purchase details" setting: off, the rule facts with
 * their rule wording and the AI is not asked; on, the AI gets the facts and
 * the purchases. `exclude` holds the keys of habits already answered.
 */
export async function noticeHabits(
	rows: HabitRow[],
	periods: { from: string; to: string }[],
	goals: Goal[],
	{
		ai,
		ask,
		exclude = new Set(),
	}: { ai: boolean; ask?: HabitAsker; exclude?: ReadonlySet<string> },
): Promise<Phrased> {
	if (!enoughHistory(rows, periods)) return { items: [], source: "rules" };
	const facts = findFacts(rows, periods, goals).filter(
		(f) => !exclude.has(f.key),
	);
	if (!ai) return ruleHabits(facts);
	return phraseHabits(
		facts,
		goals.map((g) => g.originalWords),
		ask,
		{ purchases: purchaseList(rows), exclude },
	);
}
