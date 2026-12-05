import { CATEGORY_PRESETS, type Money } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, llmIsLive, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { BANNED_WORDS, numbersIn } from "../review/insight";
import type { DetectedPattern } from "./types";

/**
 * The one or two sentences under a pattern. The detector decides that the
 * pattern exists; the model only words its numbers, and its text is guarded
 * before it replaces the rule-written sentence.
 */

type Worded = Pick<
	DetectedPattern,
	"situation" | "category" | "matched" | "of" | "weeklyCost" | "care"
>;

/** Everything the model may see: no purchases, merchants or calendar titles. */
export type ExplainInput = {
	situation: string;
	category: string;
	matched: number;
	of: number;
	weeklyCost: Money;
};

// A category outside this list is free text and could name a merchant.
const KNOWN_CATEGORIES = new Set<string>([...CATEGORY_PRESETS, "canteen"]);

const categoryName = (category: string) => category.replace(/_/g, " ");

const rounded = ({ amount, currency }: Money): Money => ({
	amount: String(
		currency === "HUF"
			? Math.round(Number(amount))
			: Math.round(Number(amount) * 100) / 100,
	),
	currency,
});

/** Null when the pattern must not be sent to the model. */
export function explainInput(p: Worded): ExplainInput | null {
	// Care patterns (#145) have their own words (`careSentence`).
	if (p.care) return null;
	// "N of your last M workouts" reads wrong; the rule words it (#239).
	if (p.situation.kind === "after_workout") return null;
	if (!KNOWN_CATEGORIES.has(p.category)) return null;
	return {
		situation: p.situation.label,
		category: categoryName(p.category),
		matched: p.matched,
		of: p.of,
		weeklyCost: rounded(p.weeklyCost),
	};
}

export function ruleSentence(p: Worded): string {
	const count =
		p.situation.kind === "after_workout"
			? `After ${p.matched} of your last ${p.of} workouts you bought ${categoryName(p.category)} within 2 hours.`
			: `${p.matched} of your last ${p.of} ${p.situation.label} included ${categoryName(p.category)}.`;
	const weekly = rounded(p.weeklyCost);
	if (Number(weekly.amount) <= 0) return count;
	return `${count} That is about ${formatMoney(Number(weekly.amount), weekly.currency)} a week.`;
}

/** Which connections a situation was read from (#239), besides purchases. */
export function usesOf(
	situation: Pick<DetectedPattern["situation"], "kind">,
): ("calendar" | "workouts")[] {
	switch (situation.kind) {
		case "long_weekday":
		case "long_day":
		case "late_day":
		case "deadline":
		case "before_deadline":
			return ["calendar"];
		case "gym_day":
		case "after_workout":
			return ["workouts"];
		default:
			return [];
	}
}

export const EXPLAIN_TASK = [
	"Describe one spending pattern the app has counted.",
	"Input: situation (plural), category, matched, of (the category appeared in `matched` of the last `of` such situations) and weeklyCost (about what it comes to per week).",
	'sentence: English, plain text, one or two sentences, at most 220 characters. Start with "<matched> of your last <of> <situation>", writing the situation and the category exactly as given.',
	"Say what happened, never why. No causes, feelings, advice or judgement. No talk of food quality, diet, health or bodies.",
	// As `formatMoney` writes it, so the model's sentence and the rule's agree.
	'Use only the numbers in the input, as digits. Write money as the app does: a space between thousands and "Ft" for HUF, as in "8 000 Ft"; another currency with its code after the amount.',
].join("\n");

export const explainSchema = z.object({ sentence: z.string() });

export type Explainer = (input: ExplainInput) => Promise<string | null>;

export function makeExplainer(deps: SeamDeps = {}): Explainer {
	return async (input) =>
		(
			await askOrNull(
				{ task: EXPLAIN_TASK, input, schema: explainSchema },
				deps,
			)
		)?.sentence ?? null;
}

export const explainer: { write: Explainer; readonly isLive: boolean } = {
	write: makeExplainer(),
	get isLive() {
		return llmIsLive();
	},
};

const MAX_CHARS = 220;
const MAX_SENTENCES = 2;
const CAUSAL =
	/\b(because|cause[sd]?|since|due to|thanks to|so you|that'?s why|why|reason|leads?|led|makes?|made|drives?|driven|trigger(s|ed)?|tired|stress(ed|ful)?|bored|hungry|craving|exhausted)\b/;
const OVERCLAIM = /\b(always|every|never|all)\b/;
// The only amount given is a weekly one.
const OTHER_PERIOD =
	/\b((a|per|each) (day|month|year)|daily|monthly|yearly|annually)\b/;
const NUMBER_WORDS =
	/\b(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|twice|thrice|half|double|triple|dozen|percent)\b/;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The model's sentence if it keeps every rule, else null. */
export function guardSentence(
	raw: string | null | undefined,
	input: ExplainInput,
): string | null {
	const text = raw?.replace(/\s+/g, " ").trim();
	if (!text || text.length > MAX_CHARS) return null;
	if (/[^\x20-\x7E‘’“”–—]/.test(text) || /[*#_`<>{}[\]%]/.test(text))
		return null;
	if (text.split(/(?<=[.!?])\s+/).length > MAX_SENTENCES) return null;
	const lower = text.toLowerCase();
	const situation = input.situation.toLowerCase();
	const count = new RegExp(
		`^${input.matched} (out )?of your last ${input.of} ${escapeRegExp(situation)}\\b`,
	);
	if (!count.test(lower) || !lower.includes(input.category)) return null;
	// The given names may hold words the rules refuse ("since", "5+").
	const own = lower.replaceAll(situation, " ").replaceAll(input.category, " ");
	if ([CAUSAL, OVERCLAIM, OTHER_PERIOD, NUMBER_WORDS].some((r) => r.test(own)))
		return null;
	const words = new Set(own.match(/[a-z]+/g) ?? []);
	if (BANNED_WORDS.some((w) => words.has(w))) return null;
	const allowed = new Set(numbersIn(JSON.stringify(input)));
	if (numbersIn(text).some((n) => !allowed.has(n))) return null;
	return text;
}
