/**
 * The model's words for a day's plan (#268): each item's cost line, the
 * suggestion, and a finished day's conclusion. The rules decide every
 * number; the model only words them, and its words are kept per set of
 * facts (`writings.ts`).
 *
 * Privacy (PRD §9.2, docs/CONSENT.md): event titles (the calendar's and the
 * user's own) reach the model only with "AI uses my calendar" on, else a
 * neutral label ("an evening event, 2 h"). Merchant names only with "AI
 * uses my purchase details" on, numbers out and people's names masked
 * (#199); else the category.
 */

import type { PrivacySettings } from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { maskPeople } from "../money/store";
import { BANNED_WORDS, numbersIn } from "../review/insight";
import type { RawTransaction } from "../review/load";
import type { Composed } from "./compose";
import { band, merchantLabel } from "./estimate";
import { type WritingStore, writtenFor } from "./writings";

const BUDGET_MS = 8000;
const LINE_MAX = 160;
const CONCLUSION_MAX = 320;

export type WordsDeps = {
	seam?: SeamDeps;
	store: WritingStore;
};

type Labelled = {
	title: string;
	eventId: string | null;
	startMin: number | null;
	endMin: number | null;
};

const hours = (min: number) => {
	const h = Math.round((min / 60) * 2) / 2;
	return `${h} h`;
};

/** What the model may call an item. */
export function labelFor(item: Labelled, calendar: boolean): string {
	if (calendar) return item.title;
	if (item.eventId === null && item.startMin === null) return "a planned spend";
	if (item.startMin === null || item.endMin === null) return "an all-day event";
	const b = band(item.startMin);
	return `${b === "afternoon" || b === "evening" ? "an" : "a"} ${b} event, ${hours(item.endMin - item.startMin)}`;
}

/** What the model may call a merchant. */
export function merchantFor(
	row: RawTransaction,
	purchases: boolean,
	hidden: ReadonlyMap<string, string | null>,
): string {
	if (!purchases) return (row.category ?? "a purchase").replace(/_/g, " ");
	const [seen] = maskPeople([row], hidden);
	return merchantLabel(seen ?? row);
}

const fmt = (m: { amount: string; currency: string } | null) =>
	m ? formatMoney(Number(m.amount), m.currency) : null;

/** Facts for the plan's lines and suggestion, private details per the switches. */
export function planFacts(
	c: Composed,
	privacy: PrivacySettings,
	hidden: ReadonlyMap<string, string | null>,
	goalWords: Map<string, string>,
) {
	const items = c.plan.items.map((i) => {
		const row = c.extraRows.get(i.id) ?? null;
		const e = i.estimate;
		return {
			what: labelFor(i, privacy.aiUsesCalendar),
			times: e.basis,
			usual: fmt(e.usual),
			low: fmt(e.low),
			high: fmt(e.high),
			extra:
				e.extra && row
					? {
							what: merchantFor(row, privacy.aiUsesPurchaseDetails, hidden),
							share: `${Math.round(e.extra.chance * 100)}%`,
							amount: fmt(e.extra.amount),
						}
					: null,
		};
	});
	const s = c.open;
	const target =
		s?.action.type === "lower"
			? c.plan.items.find(
					(i) => s.action.type === "lower" && i.id === s.action.itemId,
				)
			: undefined;
	const suggestion = s
		? {
				change:
					s.action.type === "add"
						? `add "${s.action.title}" to the day`
						: "plan the low end for one item",
				item: target ? labelFor(target, privacy.aiUsesCalendar) : null,
				from: target ? fmt(target.expected) : null,
				to: s.action.type === "lower" ? fmt(s.action.to) : null,
				keeps: fmt(s.saves),
				goal: s.goalId ? (goalWords.get(s.goalId) ?? null) : null,
			}
		: null;
	return { items, suggestion };
}

export const PLAN_WORDS_TASK = [
	"Word a day plan's cost lines for the user. The numbers are already decided.",
	"Input: items, each with what it is, times (how many past times the estimate rests on), usual, low and high (what was spent around it), and extra (something bought there now and then: what, share of the times, amount). Also suggestion: one change the app suggests, or null.",
	'lines: one line per item, same order, at most 140 characters each. Say what it usually costs from low to high, and the extra if there is one, e.g. "Usually 0 Ft, but 40% of the time a shake at Gym Bar, about 1 500 Ft." With fewer than 2 times, say there is no history for it yet.',
	'suggestion: one or two warm, short sentences that offer the change with "you could", naming what it keeps and the goal if given. Null when the input suggestion is null.',
	"Never guilt, shame or lecture. Use only numbers in the input, written as given.",
].join("\n");

const planWordsSchema = z.object({
	lines: z.array(z.string()),
	suggestion: z.string().nullable(),
});

/** The model's text if it keeps the rules, else null. */
export function guardText(
	raw: string | null | undefined,
	facts: unknown,
	max: number,
): string | null {
	const text = raw?.replace(/\s+/g, " ").trim();
	if (!text || text.length > max) return null;
	if (/[*#_`<>{}[\]]/.test(text)) return null;
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	if (BANNED_WORDS.some((w) => words.has(w))) return null;
	const allowed = new Set(numbersIn(JSON.stringify(facts)));
	if (numbersIn(text).some((n) => !allowed.has(n))) return null;
	return text;
}

export type PlanWords = { lines: (string | null)[]; suggestion: string | null };

/** The model's lines and suggestion for the plan; nulls where it gave none. */
export async function planWords(
	userId: string,
	date: string,
	facts: ReturnType<typeof planFacts>,
	deps: WordsDeps,
): Promise<PlanWords> {
	const none = {
		lines: facts.items.map(() => null),
		suggestion: null,
	};
	if (!facts.items.length && !facts.suggestion) return none;
	const got = await writtenFor(deps.store, userId, `plan:${date}`, facts, () =>
		askOrNull(
			{
				task: PLAN_WORDS_TASK,
				input: facts,
				schema: planWordsSchema,
				budgetMs: BUDGET_MS,
			},
			deps.seam,
		),
	).catch(() => null);
	if (!got) return none;
	return {
		lines: facts.items.map((item, i) =>
			guardText(got.lines?.[i], item, LINE_MAX),
		),
		suggestion: facts.suggestion
			? guardText(got.suggestion, facts.suggestion, LINE_MAX * 2)
			: null,
	};
}

/** Facts for a finished day's conclusion, or null when there is nothing to say. */
export function conclusionFacts(
	c: Composed,
	input: {
		usualDay: number | null;
		privacy: PrivacySettings;
		hidden: ReadonlyMap<string, string | null>;
		/** The day's purchases (fixed costs out), biggest first. */
		purchases: { row: RawTransaction; amount: number }[];
		eventLabels: Labelled[];
		goalWords: Map<string, string>;
	},
) {
	const p = c.plan;
	if (p.when !== "past") return null;
	const spent = Number(p.spent?.amount ?? 0);
	if (!p.set && spent <= 0 && !input.eventLabels.length) return null;
	const cal = input.privacy.aiUsesCalendar;
	const biggest = input.purchases.slice(0, 3).map((x) => ({
		what: merchantFor(x.row, input.privacy.aiUsesPurchaseDetails, input.hidden),
		amount: formatMoney(x.amount, x.row.currency),
	}));
	if (p.set)
		return {
			planned: true,
			expected: fmt(p.expected),
			spent: fmt(p.spent),
			rest: fmt(p.rest),
			items: p.items.map((i) => ({
				what: labelFor(i, cal),
				planned: fmt(i.expected),
				actual: fmt(i.actual),
			})),
			kept: cal ? p.intentions : p.intentions.length,
			goals: p.goals.map((g) => ({
				goal: input.goalWords.get(g.goalId) ?? g.words,
				planned: fmt(g.expected),
			})),
			biggest,
		};
	return {
		planned: false,
		spent: fmt(p.spent),
		usualDay:
			input.usualDay === null ? null : formatMoney(input.usualDay, c.currency),
		events: input.eventLabels.map((e) => labelFor(e, cal)),
		biggest,
	};
}

export const CONCLUSION_TASK = [
	"Draw one conclusion about a finished day for the user, in English, at most 2 short sentences, at most 300 characters.",
	"Input: planned (whether the user planned the day). Planned: expected (what the plan expected), spent, items with what was planned and actual, goals. Not planned: spent against usualDay (the user's usual day) and the day's events. biggest: the biggest purchases.",
	"Say what the day did to their money against the plan or the usual day, and one thing worth keeping or trying next time. Warm, specific, no guilt words, no lecture, no talk of food quality or bodies.",
	"Use only numbers in the input, written as given.",
].join("\n");

const conclusionSchema = z.object({ conclusion: z.string() });

/** The model's conclusion, kept per facts; null without the model. Never rule text. */
export async function conclusionFor(
	userId: string,
	date: string,
	facts: NonNullable<ReturnType<typeof conclusionFacts>>,
	deps: WordsDeps,
): Promise<string | null> {
	const got = await writtenFor(
		deps.store,
		userId,
		`conclusion:${date}`,
		facts,
		() =>
			askOrNull(
				{
					task: CONCLUSION_TASK,
					input: facts,
					schema: conclusionSchema,
					budgetMs: BUDGET_MS,
				},
				deps.seam,
			),
	).catch(() => null);
	return guardText(got?.conclusion, facts, CONCLUSION_MAX);
}
