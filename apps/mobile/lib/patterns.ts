import {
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
 * Where a pattern stands with the user: still a question ("open"), or
 * already looked after by one of their goals ("covered"). Yes and Tweak are
 * saved with their goal, so there is no answer waiting for one.
 */
export type PatternState = "open" | "covered";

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

/**
 * The kind of situation, as a short line above the name (#96), so switching
 * patterns visibly changes the hero: "Long days", "Deadlines", "Weekends".
 */
export function patternKind(situation: Pattern["situation"]): string {
	switch (situation.kind) {
		case "long_weekday":
		case "long_day":
			return "Long days";
		case "weekday":
			return situation.weekday === "sat" || situation.weekday === "sun"
				? "Weekends"
				: "Weekdays";
		case "deadline":
			return "Deadlines";
		case "gym_day":
			return "Training days";
		case "time_of_day":
			return "Time of day";
		case "long_since_food":
			return "Long gaps without food";
	}
}

/** Past this many occasions the segments get too thin to tell apart. */
export const OCCASIONS_MAX = 12;

/**
 * The count as occasions (#96): one entry per day of the situation, true
 * where the spending happened, in date order, oldest first (#204). Without
 * the dates (an older server, or ones that do not add up to the count) the
 * ones it happened come first. Null when there are too many (or none) to
 * draw as segments: the plain bar shows them instead.
 */
export function occasions(
	p: Pick<Pattern, "matched" | "of" | "occasions">,
): boolean[] | null {
	if (p.of < 1 || p.of > OCCASIONS_MAX) return null;
	const dated = p.occasions;
	if (
		dated?.length === p.of &&
		dated.filter((o) => o.happened).length === p.matched
	)
		return [...dated]
			.sort((a, b) => a.date.localeCompare(b.date))
			.map((o) => o.happened);
	const filled = Math.min(p.matched, p.of);
	return Array.from({ length: p.of }, (_, i) => i < filled);
}

/** Where each of `count` segments sits across `width`, `gap` apart. */
export function segmentLayout(
	width: number,
	count: number,
	gap: number,
): { left: number; width: number }[] {
	if (width <= 0 || count < 1) return [];
	const each = (width - gap * (count - 1)) / count;
	return Array.from({ length: count }, (_, i) => ({
		left: i * (each + gap),
		width: each,
	}));
}

/**
 * Each evidence day's spending as a share of the biggest day, 0 to 1, so a
 * 4 000 Ft day and a 1 500 Ft day look different (#96).
 */
export function dayShares(days: readonly PatternEvidenceDay[]): number[] {
	const totals = days.map((d) =>
		Number(sumMoney(d.transactions.map((t) => t.money))?.amount ?? 0),
	);
	const most = Math.max(0, ...totals);
	return totals.map((t) => (most > 0 ? t / most : 0));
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

/**
 * The goal that already looks after this spending, if there is one. The
 * server decides (`coveredByGoalId`), reading goal words the way the score
 * does: synonyms and brands, so "junk food" or "KFC" covers fast food.
 */
export function coveringGoal(
	goals: readonly Goal[],
	p: Pick<Pattern, "coveredByGoalId">,
): Goal | undefined {
	return p.coveredByGoalId === null
		? undefined
		: goals.find((g) => g.id === p.coveredByGoalId);
}

/** Covered only once the goal is loaded, so the tab can show it. */
export function patternState(
	p: Pick<Pattern, "coveredByGoalId">,
	goals: readonly Goal[],
): PatternState {
	return coveringGoal(goals, p) ? "covered" : "open";
}

/**
 * The pattern the tab opens on: the one the user tapped, else the first that
 * is still a question, else the first.
 */
export function pickLead(
	patterns: readonly Pattern[],
	goals: readonly Goal[],
	chosenId: string | null,
): Pattern | null {
	return (
		patterns.find((p) => p.id === chosenId) ??
		patterns.find((p) => patternState(p, goals) === "open") ??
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
 * What "Fine for me" means: said before it is saved, and again next to Undo
 * once it is.
 */
export function fineMessage(category: string): string {
	return `Moosa won't bring up ${categoryWords(category)} patterns again, and these purchases count as a treat on purpose in your score, up to any limit you've set for them.`;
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
