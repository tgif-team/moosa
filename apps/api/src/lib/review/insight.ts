import type {
	CheckinFeel,
	CheckinTag,
	DailyReview,
	DayFeel,
	PurchaseContextKind,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, llmIsLive, type SeamDeps } from "../llm-seam";

/**
 * The review's insight: one or two sentences on what shaped the day plus
 * one small "try tomorrow" (docs/SCORE.md). The engine already writes a
 * deterministic one; an LLM may reword it, from the computed breakdown
 * only, and its text is guarded before it replaces the engine's.
 */

/**
 * Everything the LLM may see (PRD §9.2): the computed breakdown only. No
 * transactions, no merchants beyond what the reasons already say, no
 * calendar titles, no Pause reasons.
 */
export type InsightLlmInput = {
	score: number;
	tier: string;
	stage: "early" | "full";
	contributors: { key: string; value: number | null; reason: string }[];
	goalCheckIns: Record<string, string | number>[];
	todaysRoom: { label: string; amount: string; currency: string } | null;
	/** The engine's own wording, as a fallback and a style hint. */
	draft: string;
	/** Habits the user confirmed in onboarding (#46), if any. */
	knownHabits?: string[];
	/**
	 * #65: what the user said was going on behind the day's purchases, kinds
	 * only (never their note).
	 */
	purchaseContext?: PurchaseContextKind[];
	/**
	 * #66: how the user said the day felt (their check-in), the scale step
	 * and tags only (never their sentence). Context, never part of the score.
	 */
	dayFeel?: DayFeel;
	/**
	 * #237: the day's biggest everyday purchases (at most three), so the
	 * text can name them: merchant name (digit words removed), category
	 * and whether it was late at night. No amounts, times, ids or notes.
	 */
	purchases?: {
		merchant: string;
		category: string | null;
		lateNight: boolean;
	}[];
};

/** Returns the reworded insight, or null to keep the engine's. */
export type InsightLlm = (
	input: InsightLlmInput,
	signal: AbortSignal,
) => Promise<string | null>;

export const insightSchema = z.object({ insight: z.string() });

export const INSIGHT_TASK = [
	"Write the short insight under the user's daily money score.",
	"Input: the computed breakdown of the day only (score, tier, contributors with their reasons, goal check-ins, today's room) and draft, the engine's own wording.",
	'insight: English, plain text. One sentence on what shaped the day, then, only if the draft has one, "Try tomorrow: <one small, concrete step>". At most 3 sentences and 300 characters in total.',
	"Be specific: keep the names the draft uses (shops, goal subjects); purchases, if present, are the day's biggest purchases you may name. Never write a line that would fit anyone's day.",
	"The step must be something the user can simply do. Never mention alerts, notifications, reminders, settings or app features, and never the word room.",
	'If the draft has no "Try tomorrow", write none.',
	"Friendly and calm, never shaming; the choice is the user's. Do not comment on food quality, health, calories, weight or bodies.",
	"Use only numbers that appear in the input, written the same way (a thousands separator is fine). If unsure, use no numbers.",
	"knownHabits, if present, are habits the user confirmed about themselves; use one only when it helps the try-tomorrow step fit.",
	"purchaseContext, if present, is what the user said was going on behind some of the day's purchases: planned, needed, rough_day, treat (on purpose) or impulse.",
	"If it has rough_day, be extra gentle: acknowledge the day was hard and keep the try-tomorrow step small and kind. Never link the mood to the spending as a fault.",
	"If it has impulse, thank the user for being honest about it, warmly and briefly; never shame or scold.",
	"Planned, needed and treat were choices the user made on purpose; you may say so.",
	"dayFeel, if present, is how the user said the day felt in their morning check-in: feel on a five-step scale (rough, low, okay, good, great) and up to three tags (tired, stressed, rushed, busy, social, calm, focused, special).",
	'If dayFeel is present, open by reflecting it in the user\'s own words, e.g. "A tiring, busy day." Use the feel or one of the tags as a word in the text.',
	'The feel is context, not a cause: never say or hint that the mood led to spending or to the score (no "because", "due to", "made you"). On a rough or low day, be gentle and keep the try-tomorrow step small.',
].join("\n");

/** The real writer, on the shared client. Null keeps the engine's text. */
export function makeInsightLlm(deps: SeamDeps = {}): InsightLlm {
	return async (input, signal) =>
		(
			await askOrNull(
				{ task: INSIGHT_TASK, input, schema: insightSchema },
				deps,
				signal,
			)
		)?.insight ?? null;
}

/**
 * `isLive` mirrors the client's mock mode (no MISTRAL_API_KEY): while it is
 * false, `write` makes no call and the engine's insight is kept.
 */
export const insightLlm: { write: InsightLlm; readonly isLive: boolean } = {
	write: makeInsightLlm(),
	get isLive() {
		return llmIsLive();
	},
};

export const INSIGHT_TIMEOUT_MS = 3000;
const MAX_INSIGHT_CHARS = 400;
const MAX_SENTENCES = 3;

export type InsightPurchase = NonNullable<InsightLlmInput["purchases"]>[number];

export function insightInput(
	review: DailyReview,
	knownHabits: string[] = [],
	purchaseContext: PurchaseContextKind[] = [],
	dayFeel?: DayFeel,
	purchases: InsightPurchase[] = [],
): InsightLlmInput | null {
	if (
		review.score === null ||
		review.tier === null ||
		review.stage === "learning"
	)
		return null;
	return {
		score: review.score,
		tier: review.tier.label,
		stage: review.stage,
		contributors: review.contributors.map((c) => ({
			key: c.key,
			value: c.value,
			reason: c.reason,
		})),
		goalCheckIns: review.goalCheckIns.map(
			(g): Record<string, string | number> => {
				if (g.type === "limit")
					return {
						type: g.type,
						goal: g.label,
						subject: g.subject,
						period: g.period,
						cap: g.cap.amount,
						spentSoFar: g.spentSoFar.amount,
						yesterday: g.yesterday.amount,
						yesterdayPercentOfCap: Math.round(g.yesterdayShareOfCap * 100),
						status: g.status,
						todayRoom: g.todayRoom.amount,
						daysLeft: g.daysLeft,
						currency: g.cap.currency,
					};
				if (g.type === "swap")
					return {
						type: g.type,
						goal: g.label,
						avoid: g.avoid,
						prefer: g.prefer,
						avoidCount: g.avoidCount,
						preferCount: g.preferCount,
						yesterdayAvoid: g.yesterdayAvoid,
						yesterdayPrefer: g.yesterdayPrefer,
						status: g.status,
					};
				return {
					type: g.type,
					goal: g.label,
					target: g.target.amount,
					daysLeft: g.daysLeft,
					perDayNeeded: g.perDayNeeded.amount,
					currency: g.target.currency,
				};
			},
		),
		todaysRoom: review.todaysRoom
			? {
					label: review.todaysRoom.label,
					amount: review.todaysRoom.amount.amount,
					currency: review.todaysRoom.amount.currency,
				}
			: null,
		draft: review.insight,
		...(knownHabits.length ? { knownHabits } : {}),
		...(purchaseContext.length ? { purchaseContext } : {}),
		...(dayFeel ? { dayFeel } : {}),
		...(purchases.length ? { purchases: purchases.slice(0, 3) } : {}),
	};
}

/** Promises about features the app doesn't have, and the app's own jargon (#237). */
const NO_SUCH_THING =
	/\b(alerts?|notifications?|notify|reminders?|remind|settings?|set up|app|room)\b/i;

/** Names the draft uses (shops, goal subjects) that a rewording must keep at least one of. */
export function draftNames(input: InsightLlmInput): string[] {
	const draft = input.draft.toLowerCase();
	const candidates = [
		...(input.purchases ?? []).map((p) => p.merchant),
		...input.goalCheckIns.flatMap((g) =>
			[g.subject, g.avoid, g.prefer, g.goal].filter(
				(x): x is string => typeof x === "string",
			),
		),
	];
	return [
		...new Set(
			candidates
				.map((c) => c.toLowerCase().replace(/_/g, " "))
				.filter((c) => c.length > 2 && draft.includes(c)),
		),
	];
}

/**
 * Words that count as naming the check-in, by word start: "tiring" names
 * "tired", "stressful" names "stressed".
 */
const FEEL_WORDS: Record<CheckinFeel | CheckinTag, string[]> = {
	rough: ["rough", "hard", "tough", "heavy"],
	low: ["low", "flat", "heavy"],
	okay: ["okay", "ok", "steady", "ordinary"],
	good: ["good", "nice"],
	great: ["great", "wonderful", "brilliant", "lovely"],
	tired: ["tired", "tiring", "exhaust", "draining"],
	stressed: ["stress"],
	rushed: ["rush", "hectic"],
	busy: ["busy", "full"],
	social: ["social", "friend", "people"],
	calm: ["calm", "quiet", "relax", "peaceful"],
	focused: ["focus", "productive"],
	special: ["special", "celebrat"],
};

/** True when the text names the day's feel or one of its tags. */
export function namesDayFeel(text: string, day: DayFeel): boolean {
	const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
	const stems = [day.feel, ...day.tags].flatMap((k) => FEEL_WORDS[k]);
	return words.some((w) => stems.some((s) => w.startsWith(s)));
}

/** Wording that makes the mood the cause of the spending or the score. */
const CAUSAL =
	/\b(because|due to|caused|made you|led you|that's why|so you)\b/i;

const an = (word: string) => (/^[aeiou]/.test(word) ? "an" : "a");

function listed(words: string[]): string {
	if (words.length <= 1) return words.join("");
	return `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

/**
 * The engine's own line for a check-in, said before its insight: "You
 * called it a rough day: tired and stressed." It only reflects; it never
 * links the feel to money.
 */
export function feelLine(day: DayFeel): string {
	const tags = day.tags.length ? `: ${listed(day.tags)}` : "";
	return `You called it ${an(day.feel)} ${day.feel} day${tags}.`;
}

/** The engine's insight with the check-in reflected first, when there is one. */
export function withFeel(text: string, day: DayFeel | undefined): string {
	return day ? `${feelLine(day)} ${text}` : text;
}

/** Shaming, diet and body words the insight must never use (whole words, lower case). */
export const BANNED_WORDS = [
	"shame",
	"shameful",
	"ashamed",
	"guilt",
	"guilty",
	"lazy",
	"failure",
	"failed",
	"fail",
	"irresponsible",
	"stupid",
	"pathetic",
	"careless",
	"terrible",
	"awful",
	"disappointing",
	"bad",
	"naughty",
	"cheat",
	"cheated",
	"diet",
	"dieting",
	"calorie",
	"calories",
	"kcal",
	"weight",
	"fat",
	"skinny",
	"body",
	"bmi",
	"carbs",
	"healthy",
	"unhealthy",
	"binge",
];

/** Numbers as written, thousands separators removed: "12,400" or "12 400" → "12400", "1.5" → "1.5". */
export function numbersIn(text: string): string[] {
	const joined = text.replace(
		/(?<![\d.,])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?![\d])/g,
		(g) => g.replace(/[ \u00a0\u202f]/g, ""),
	);
	return (joined.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => {
		const noThousands = n.replace(/,(?=\d{3}(?:\D|$))/g, "");
		return noThousands.replace(/,/g, ".").replace(/\.0+$/, "");
	});
}

/**
 * Numbers spelled out in words. "one" is left out: it is mostly a pronoun
 * ("one small step"), and the guard would refuse good text for it.
 */
export const NUMBER_WORDS = new Set([
	"zero",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
	"twenty",
	"thirty",
	"forty",
	"fifty",
	"sixty",
	"seventy",
	"eighty",
	"ninety",
	"hundred",
	"hundreds",
	"thousand",
	"thousands",
	"million",
	"millions",
	"billion",
	"dozen",
	"dozens",
]);

/** The number words in a text, lower case, in order ("twenty-five" gives both). */
export function numberWordsIn(text: string): string[] {
	return (text.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) =>
		NUMBER_WORDS.has(w),
	);
}

/**
 * The first number, in digits or in words, that the text has and the input
 * doesn't, written the same way; undefined when there is none. A number word
 * passes only when the input itself uses that word (the draft's "last three
 * weeks"), so "three thousand" for 3000 is refused.
 */
export function inventedNumber(
	text: string,
	input: unknown,
): string | undefined {
	const json = JSON.stringify(input);
	const digits = new Set(numbersIn(json));
	const invented = numbersIn(text).find((n) => !digits.has(n));
	if (invented !== undefined) return invented;
	const words = new Set(numberWordsIn(json));
	return numberWordsIn(text).find((w) => !words.has(w));
}

export type GuardResult =
	| { ok: true; text: string }
	| { ok: false; why: string };

/** Accepts the LLM's insight only if it keeps every rule; otherwise says why. */
export function guardInsight(
	raw: string | null | undefined,
	input: InsightLlmInput,
): GuardResult {
	if (!raw) return { ok: false, why: "empty" };
	const text = raw.replace(/\s+/g, " ").trim();
	if (!text) return { ok: false, why: "empty" };
	if (text.length > MAX_INSIGHT_CHARS) return { ok: false, why: "too long" };
	// English, plain text: Latin letters and common punctuation only.
	if (/[^\x20-\x7E‘’“”–—×]/.test(text))
		return { ok: false, why: "not plain English" };
	if (/[*#_`<>{}[\]]/.test(text)) return { ok: false, why: "markup" };
	const wantsStep = /\btry tomorrow\b/i.test(input.draft);
	if (/\btry tomorrow\b/i.test(text) !== wantsStep)
		return { ok: false, why: wantsStep ? "no try tomorrow" : "added a step" };
	if (NO_SUCH_THING.test(text))
		return { ok: false, why: "names a feature or jargon" };
	const names = draftNames(input);
	const lower = text.toLowerCase();
	if (names.length && !names.some((n) => lower.includes(n)))
		return { ok: false, why: "lost the specifics" };
	const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
	if (sentences.length > MAX_SENTENCES)
		return { ok: false, why: "too many sentences" };
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	const banned = BANNED_WORDS.find((w) => words.has(w));
	if (banned) return { ok: false, why: `banned word: ${banned}` };
	const invented = inventedNumber(text, input);
	if (invented !== undefined)
		return { ok: false, why: `number not in the breakdown: ${invented}` };
	if (input.dayFeel) {
		if (!namesDayFeel(text, input.dayFeel))
			return { ok: false, why: "does not reflect the check-in" };
		if (CAUSAL.test(text))
			return { ok: false, why: "links the day's feel to the spending" };
	}
	return { ok: true, text };
}

export type WrittenInsight = { text: string; source: "rules" | "llm" };

/**
 * The insight for a computed review: the LLM's wording when it answers in
 * time and passes the guard, otherwise (silently) the engine's own.
 */
export async function composeInsight(
	review: DailyReview,
	llm: InsightLlm = (i, s) => insightLlm.write(i, s),
	timeoutMs = INSIGHT_TIMEOUT_MS,
	knownHabits: string[] = [],
	purchaseContext: PurchaseContextKind[] = [],
	dayFeel?: DayFeel,
	purchases: InsightPurchase[] = [],
): Promise<WrittenInsight> {
	const fallback: WrittenInsight = {
		text: withFeel(review.insight, dayFeel),
		source: "rules",
	};
	const input = insightInput(
		review,
		knownHabits,
		purchaseContext,
		dayFeel,
		purchases,
	);
	if (!input) return fallback;
	const controller = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<null>((resolve) => {
		timer = setTimeout(() => {
			controller.abort();
			resolve(null);
		}, timeoutMs);
	});
	try {
		const raw = await Promise.race([
			llm(input, controller.signal).catch(() => null),
			timeout,
		]);
		const guarded = guardInsight(raw, input);
		return guarded.ok ? { text: guarded.text, source: "llm" } : fallback;
	} finally {
		clearTimeout(timer);
	}
}

/** The issue's interface: the insight text only. */
export async function writeInsight(review: DailyReview): Promise<string> {
	return (await composeInsight(review)).text;
}
