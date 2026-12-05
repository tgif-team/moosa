import {
	type CreateGoal,
	categoryLabel,
	categoryWords,
	type Goal,
	type Money,
	type Pattern,
	type PatternEvidenceDay,
} from "@moosa/shared";
import { splitMoney, sumMoney } from "./display";

// The Patterns tab (#68), in words and choices: what a pattern is called,
// which one leads the tab, and what its rows say. No React here, so all of
// it is tested (test/patterns.test.ts). The data hooks are in patterns-data.

/** How many evidence days show before "Show all". */
export const DAYS_SHOWN = 2;

/**
 * Where a pattern stands with the user: still a question ("open"), already
 * looked after by one of their goals ("covered"), or answered Yes or Tweak
 * with no goal saved yet ("unfinished": the server keeps the answer before
 * the goal exists).
 */
export type PatternState = "open" | "covered" | "unfinished";

function situationWords(situation: Pattern["situation"]): string {
	if (situation.kind === "time_of_day" && situation.timeOfDay)
		return situation.timeOfDay === "night"
			? "at night"
			: `in the ${situation.timeOfDay}`;
	return `on ${situation.label}`;
}

/** "Fast food on long Tuesdays": the spending, then when it keeps happening. */
export function patternTitle(
	p: Pick<Pattern, "situation" | "category">,
): string {
	return `${categoryLabel(p.category)} ${situationWords(p.situation)}`;
}

/** The one big number: "5" with "of the last 6" beside it. */
export function patternCount(p: Pick<Pattern, "matched" | "of">): {
	value: string;
	unit: string;
} {
	return { value: String(p.matched), unit: `of the last ${p.of}` };
}

/** How much of the bar is filled, 0 to 1. */
export function patternFraction(p: Pick<Pattern, "matched" | "of">): number {
	return p.of > 0 ? Math.min(1, p.matched / p.of) : 0;
}

/**
 * The weekly cost for an "about" figure: forints to the nearest hundred, so
 * "about 2 500 Ft" and not "about 2 455 Ft". Null when it comes to nothing.
 */
export function weeklyAbout(
	money: Money,
): { value: string; unit: string } | null {
	const amount = Number(money.amount);
	if (!(amount > 0)) return null;
	// Under fifty forints a week would round to nothing: keep it as it is.
	const rounded =
		money.currency === "HUF"
			? Math.round(amount / 100) * 100 || amount
			: amount;
	return splitMoney({ amount: String(rounded), currency: money.currency });
}

/** The count as one spoken sentence, for a screen reader. */
export function patternSummary(
	p: Pick<Pattern, "situation" | "category" | "matched" | "of">,
): string {
	return `${p.matched} of your last ${p.of} ${p.situation.label} included ${categoryWords(p.category)}`;
}

/** Lower case, with anything that is not a letter or digit as one space. */
const plain = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

/**
 * Whether a goal's own words ("delivery", "Food delivery", "fast_food") name
 * this category, by its key or its label as whole words. The server reads
 * goal words more widely (synonyms, brands: score/match.ts); the phone only
 * needs the plain cases, and a miss just leaves the question on the tab.
 */
function names(words: string, category: string): boolean {
	const text = ` ${plain(words)} `;
	return [plain(category), plain(categoryLabel(category))].some(
		(name) => name.length > 0 && text.includes(` ${name} `),
	);
}

/** The goal that already looks after this spending, if there is one. */
export function coveringGoal(
	goals: readonly Goal[],
	p: Pick<Pattern, "category">,
): Goal | undefined {
	return goals.find(
		(g) =>
			(g.type === "limit" && names(g.subject, p.category)) ||
			(g.type === "swap" && names(g.avoid, p.category)),
	);
}

export function patternState(
	p: Pick<Pattern, "category" | "verdict">,
	goals: readonly Goal[],
): PatternState {
	if (coveringGoal(goals, p)) return "covered";
	return p.verdict === "yes" || p.verdict === "tweak" ? "unfinished" : "open";
}

/**
 * The pattern the tab opens on: the one the user tapped, else the first that
 * is still a question, else the first waiting for its goal, else the first.
 */
export function pickLead(
	patterns: readonly Pattern[],
	goals: readonly Goal[],
	chosenId: string | null,
): Pattern | null {
	const state = (p: Pattern) => patternState(p, goals);
	return (
		patterns.find((p) => p.id === chosenId) ??
		patterns.find((p) => state(p) === "open") ??
		patterns.find((p) => state(p) === "unfinished") ??
		patterns[0] ??
		null
	);
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
	"Jan",
	"Feb",
	"Mar",
	"Apr",
	"May",
	"Jun",
	"Jul",
	"Aug",
	"Sep",
	"Oct",
	"Nov",
	"Dec",
];

/** "2026-12-01" as "Tue 1 Dec". Built by hand so no time zone can shift it. */
export function shortDay(iso: string): string {
	const [year = 1970, month = 1, day = 1] = iso.split("-").map(Number);
	const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
	return `${WEEKDAYS[weekday]} ${day} ${MONTHS[month - 1]}`;
}

/** One evidence day as a row: the day, where, and what it came to. */
export function evidenceRow(day: PatternEvidenceDay): {
	title: string;
	subtitle: string;
	money: Money;
	/** The purchase the row opens. */
	transactionId: string;
} {
	const first = day.transactions[0];
	if (!first) throw new Error("An evidence day has at least one purchase");
	const places = [
		...new Set(day.transactions.map((t) => t.merchantName ?? t.merchantRaw)),
	];
	const more = places.length - 1;
	return {
		title: shortDay(day.date),
		subtitle: more > 0 ? `${places[0]} and ${more} more` : (places[0] ?? ""),
		money: sumMoney(day.transactions.map((t) => t.money)) ?? first.money,
		transactionId: first.id,
	};
}

export function visibleDays<T>(days: readonly T[], expanded: boolean): T[] {
	return expanded ? [...days] : days.slice(0, DAYS_SHOWN);
}

/**
 * The one question under a pattern. Convenience food on training days or on
 * hard days (#145) is never a fault, so it asks for a plan instead.
 */
export function patternQuestion(p: Pick<Pattern, "care">): string {
	return p.care?.question ?? "Would you like to change this?";
}

/**
 * The server drafts a Swap with the category's key in "Instead of"
 * ("fast_food"). People read and edit that field, so it goes in words; the
 * score matches "fast food" to the same category.
 */
export function readableDraft(draft: CreateGoal): CreateGoal {
	if (draft.type !== "swap") return draft;
	return { ...draft, avoid: categoryWords(draft.avoid) };
}

/** What "Fine for me" means, said before it is saved: it can't be undone. */
export function fineMessage(category: string): string {
	return `Moosa won't bring up ${categoryWords(category)} patterns again.`;
}

/** The tab with nothing to show: still learning, or nothing found. */
export function emptyCopy(learning: boolean): { title: string; body: string } {
	return learning
		? {
				title: "Learning you",
				body: "Moosa needs a couple of weeks of purchases before it can see patterns.",
			}
		: {
				title: "Nothing repeats yet",
				body: "When the same situation keeps coming before the same spending, it shows up here.",
			};
}
