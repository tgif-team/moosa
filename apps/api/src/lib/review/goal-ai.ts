import { createHash } from "node:crypto";
import { CATEGORY_LABELS, type Goal, type Transaction } from "@moosa/shared";
import { z } from "zod";
import {
	type GoalPhrase,
	goalPhrases,
	knownCategory,
	matchGoals,
	phraseStrength,
} from "../score/match";
import type { GoalMatch } from "../score/types";

/**
 * AI goal matching (issue #65, docs/SCORE.md "Where AI does the work").
 *
 * The phrase rules (`score/match.ts`) still decide the clear cases. Only
 * unclear purchase–goal pairs (`goalCandidates`) go to the AI, all in one
 * call per review load, and each valid answer is stored so the next load
 * reuses it instead of asking again. The engine gets the result through
 * `ScoreInput.goalMatches`, which replaces the rules for every purchase
 * listed, so a listed purchase carries the rules' answer for the goals the
 * AI did not decide.
 */

/** One stored AI answer for a purchase and a goal. */
export type GoalDecision = { counts: boolean; side: "avoid" | "prefer" | null };

/** transactionId → goalId → the AI's decision (for the goal's current words). */
export type GoalDecisions = Map<string, Map<string, GoalDecision>>;

/** At most this many purchases go into one call; the rest are asked on a later load. */
export const MAX_AI_PURCHASES = 60;

/**
 * Categories close enough that a purchase in one may still belong to a goal
 * worded around the other ("junk food" and a delivery order, a "night out"
 * goal and a restaurant). Symmetric.
 */
const NEIGHBOURS: [string, string][] = [
	["fast_food", "delivery"],
	["fast_food", "restaurant"],
	["delivery", "restaurant"],
	["restaurant", "bars"],
	["restaurant", "coffee"],
	["bars", "entertainment"],
	["shopping", "entertainment"],
	// #185: a canteen is a sit-down meal, close to eating out and fast food,
	// never to delivery.
	["canteen", "restaurant"],
	["canteen", "fast_food"],
];

const near = (a: string, b: string) =>
	a === b ||
	NEIGHBOURS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/**
 * The purchase's category when Moosa knows it: a preset or a known brand
 * (`knownCategory`), or one of the app's other named categories ("canteen",
 * "subscription"), which are just as clear. Null otherwise.
 */
function clearCategory(t: Transaction): string | null {
	const known = knownCategory(t);
	if (known !== null) return known;
	const cat = t.category?.trim().toLowerCase().replace(/ /g, "_");
	return cat && cat !== "other" && cat in CATEGORY_LABELS ? cat : null;
}

/** The goal's words, hashed: a stored decision only holds while they are unchanged. */
export function goalWordsHash(g: Goal): string {
	const words =
		g.type === "limit"
			? [g.type, g.originalWords, g.subject]
			: g.type === "swap"
				? [g.type, g.originalWords, g.avoid, g.prefer]
				: [g.type, g.originalWords];
	return createHash("sha256")
		.update(JSON.stringify(words))
		.digest("hex")
		.slice(0, 32);
}

const sidesOf = (g: Goal, phrases: Map<string, GoalPhrase>): GoalPhrase[] =>
	(g.type === "limit"
		? [phrases.get(`${g.id}:subject`)]
		: g.type === "swap"
			? [phrases.get(`${g.id}:avoid`), phrases.get(`${g.id}:prefer`)]
			: []
	).filter((p): p is GoalPhrase => p !== undefined);

/**
 * The candidate filter: is this purchase–goal pair unclear enough for the
 * AI? Never when a rule matches it strongly (its category or a known brand
 * names the goal's category). Otherwise yes when any of:
 *
 * 1. the rules matched only on one of the goal's own words in the merchant
 *    name (a weak match);
 * 2. the purchase has no known category (none, "other" or not one of the
 *    app's categories, and no known brand), so the rules cannot tell;
 * 3. the goal's words name no known category ("impulse buys", "sugary
 *    snacks"), so the rules only have keywords;
 * 4. the purchase's category is the goal's or a close neighbour of it
 *    (`NEIGHBOURS`: fast food, delivery and restaurants; restaurants and
 *    bars or coffee; bars, entertainment and shopping; a canteen and
 *    restaurants or fast food, never delivery, #185).
 *
 * A purchase in a clearly different category (groceries against a "less
 * junk food" goal, transport against "fewer nights out") stays with the
 * rules. Savings goals are never matched.
 */
export function isCandidate(
	t: Transaction,
	g: Goal,
	phrases: Map<string, GoalPhrase>,
): boolean {
	if (g.type === "save_toward") return false;
	const sides = sidesOf(g, phrases);
	const strengths = sides.map((p) => phraseStrength(p, t));
	if (strengths.includes("strong")) return false;
	if (strengths.includes("weak")) return true;
	const category = clearCategory(t);
	if (category === null) return true;
	const goalCategories = sides.flatMap((p) => [...p.categories]);
	if (goalCategories.length === 0) return true;
	return goalCategories.some((c) => near(c, category));
}

/**
 * The unclear pairs still undecided for the goals' current words, newest
 * purchase first, at most MAX_AI_PURCHASES purchases. Fixed costs (rent,
 * bills) are left out: the engine does not judge them.
 */
export function goalCandidates(
	transactions: Transaction[],
	goals: Goal[],
	opts: { fixed?: Set<string>; decided?: GoalDecisions } = {},
): { transaction: Transaction; goalIds: string[] }[] {
	const phrases = goalPhrases(goals);
	const out: { transaction: Transaction; goalIds: string[] }[] = [];
	const newestFirst = [...transactions].sort(
		(a, b) =>
			b.occurredAt.localeCompare(a.occurredAt) || a.id.localeCompare(b.id),
	);
	for (const t of newestFirst) {
		if (opts.fixed?.has(t.id)) continue;
		const done = opts.decided?.get(t.id);
		const goalIds = goals
			.filter((g) => !done?.has(g.id) && isCandidate(t, g, phrases))
			.map((g) => g.id);
		if (goalIds.length > 0) out.push({ transaction: t, goalIds });
		if (out.length >= MAX_AI_PURCHASES) break;
	}
	return out;
}

/**
 * The merchant as the AI sees it: the cleaned merchant name, or the
 * statement text without any word holding a digit (card, account and
 * reference numbers), at most 60 characters.
 */
export function merchantLabel(t: Transaction): string {
	const text = t.merchantName?.trim() || t.merchantRaw;
	return text
		.split(/\s+/)
		.filter((w) => w && !/\d/.test(w))
		.join(" ")
		.slice(0, 60);
}

export const GOAL_MATCH_TASK = [
	"Decide which of the user's purchases count toward which of their money goals.",
	"Input: goals (ref, type, the user's own words, and for a limit what it limits, for a swap what to avoid and what to prefer instead) and purchases (ref, merchant name, category or null, and the refs of the goals to decide for that purchase).",
	"Return one decision for every purchase and every goal ref listed on it: purchase ref, goal ref, counts, side.",
	'Limit goal: counts is true when the purchase is the kind of spending the goal limits; side is "none".',
	'Swap goal: counts is true with side "avoid" when the purchase is what the user wants to avoid, or side "prefer" when it is what they want instead; otherwise counts is false and side is "none".',
	"Delivery means food ordered to be brought to the user (Wolt, Foodora, takeaway ordered in). A canteen, cafeteria, menza or a meal eaten at the place is not delivery.",
	"Judge only from the merchant name and the category, the way the user would read their own goal. When unsure, counts is false. Never add purchases or goals that are not in the input.",
].join("\n");

export const goalMatchSchema = z.object({
	decisions: z.array(
		z.object({
			purchase: z.string(),
			goal: z.string(),
			counts: z.boolean(),
			side: z.enum(["avoid", "prefer", "none"]),
		}),
	),
});
export type GoalMatchAnswer = z.infer<typeof goalMatchSchema>;

export type GoalMatchPrompt = {
	input: Record<string, unknown>;
	/** Short refs back to ids. */
	purchases: Map<string, string>;
	goals: Map<string, Goal>;
	/** purchase ref → goal refs asked. */
	asked: Map<string, string[]>;
};

/**
 * Everything the AI sees for goal matching: per goal its type and words;
 * per purchase the merchant label, the category and which goals to decide.
 * No amounts, dates, ids or statement numbers.
 */
export function goalMatchPrompt(
	candidates: { transaction: Transaction; goalIds: string[] }[],
	goals: Goal[],
): GoalMatchPrompt {
	const used = new Set(candidates.flatMap((c) => c.goalIds));
	const goalRefs = new Map<string, Goal>();
	const refOf = new Map<string, string>();
	for (const g of goals) {
		if (!used.has(g.id)) continue;
		const ref = `g${goalRefs.size + 1}`;
		goalRefs.set(ref, g);
		refOf.set(g.id, ref);
	}
	const purchases = new Map<string, string>();
	const asked = new Map<string, string[]>();
	const items = candidates.map((c, i) => {
		const ref = `p${i + 1}`;
		const refs = c.goalIds.map((id) => refOf.get(id) as string);
		purchases.set(ref, c.transaction.id);
		asked.set(ref, refs);
		return {
			ref,
			merchant: merchantLabel(c.transaction),
			category: c.transaction.category ?? null,
			goals: refs,
		};
	});
	return {
		input: {
			goals: [...goalRefs].map(([ref, g]) =>
				g.type === "limit"
					? { ref, type: g.type, words: g.originalWords, limits: g.subject }
					: g.type === "swap"
						? {
								ref,
								type: g.type,
								words: g.originalWords,
								avoid: g.avoid,
								prefer: g.prefer,
							}
						: { ref, type: g.type, words: g.originalWords },
			),
			purchases: items,
		},
		purchases,
		goals: goalRefs,
		asked,
	};
}

/**
 * Strict reading of the AI's answer. A purchase counts as decided only when
 * every goal asked for it has exactly one valid answer (a swap that counts
 * needs a side); any missing, repeated or invalid answer leaves the whole
 * purchase to the rules, unstored, so it is asked again next time.
 */
export function readGoalAnswer(
	prompt: GoalMatchPrompt,
	answer: unknown,
): GoalDecisions {
	const out: GoalDecisions = new Map();
	const parsed = goalMatchSchema.safeParse(answer);
	if (!parsed.success) return out;
	const byPair = new Map<string, GoalMatchAnswer["decisions"]>();
	for (const d of parsed.data.decisions) {
		const key = `${d.purchase}|${d.goal}`;
		byPair.set(key, [...(byPair.get(key) ?? []), d]);
	}
	for (const [pRef, gRefs] of prompt.asked) {
		const decided = new Map<string, GoalDecision>();
		for (const gRef of gRefs) {
			const goal = prompt.goals.get(gRef);
			const answers = byPair.get(`${pRef}|${gRef}`) ?? [];
			const d = answers[0];
			if (!goal || !d || answers.length !== 1) break;
			if (!d.counts) decided.set(goal.id, { counts: false, side: null });
			else if (goal.type === "limit")
				decided.set(goal.id, { counts: true, side: null });
			else if (d.side !== "none")
				decided.set(goal.id, { counts: true, side: d.side });
			else break;
		}
		if (decided.size === gRefs.length)
			out.set(prompt.purchases.get(pRef) as string, decided);
	}
	return out;
}

/**
 * `ScoreInput.goalMatches` for these transactions: every purchase with an
 * AI decision, listing the goals it counts toward. Goals the AI did not
 * decide for it keep the rules' answer. Undefined when nothing was decided.
 *
 * A stored decision only counts while its pair is still unclear
 * (`isCandidate`): when the rules have since become sure (#185: a canteen
 * is not delivery), their answer wins, so a wrong first answer stored for
 * good does not keep moving the score.
 */
export function goalMatchesFor(
	transactions: Transaction[],
	goals: Goal[],
	decisions: GoalDecisions | undefined,
): Record<string, GoalMatch[]> | undefined {
	if (!decisions || decisions.size === 0) return undefined;
	const phrases = goalPhrases(goals);
	const out: Record<string, GoalMatch[]> = {};
	for (const t of transactions) {
		const decided = decisions.get(t.id);
		if (!decided) continue;
		const rules = matchGoals(t, goals, phrases);
		const matches: GoalMatch[] = [];
		for (const g of goals) {
			if (g.type === "save_toward") continue;
			const ai = isCandidate(t, g, phrases) ? decided.get(g.id) : undefined;
			if (ai) {
				if (!ai.counts) continue;
				matches.push(
					g.type === "limit" || ai.side === null
						? g.id
						: { goalId: g.id, side: ai.side },
				);
				continue;
			}
			const side = rules.get(g.id);
			if (side === "subject" || side === undefined) {
				if (side) matches.push(g.id);
			} else matches.push({ goalId: g.id, side });
		}
		out[t.id] = matches;
	}
	return Object.keys(out).length > 0 ? out : undefined;
}
