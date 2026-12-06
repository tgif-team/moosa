import {
	type Goal,
	type Money,
	type ReviewRangeItem,
	readableKeys,
	type ScoreTier,
	tierForScore,
	WEEK_LEVEL_BAND,
	WEEK_TREND_MIN_DAYS,
	type WeekGoal,
} from "@moosa/shared";
import {
	capitalise,
	formatDate,
	formatMoney,
	formatTime,
	localDate,
	splitMoney,
} from "./display";

/** "Yesterday", "Today", or any other day as its "YYYY-MM-DD" date. */
export type DaySelection = "Yesterday" | "Today" | string;

export const WEEK_LEARNING_LINE = "Your week fills in as Moosa learns you.";

/**
 * The unit beside the Today card's average. The card rolls over the last
 * seven days while the check-in counts from Monday, so the two can differ
 * until Sunday; this names the card's window.
 */
export const WEEK_AVERAGE_UNIT = "7-day average";

/** A scored day never draws less than this, so it stays visible. */
export const MIN_COLUMN_FILL = 0.08;

const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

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

export function isReviewDay(x: string): x is "Yesterday" | "Today" {
	return x === "Yesterday" || x === "Today";
}

// Dates are UTC midnights of the "YYYY-MM-DD" string, so no time zone shifts them.
function utcDay(date: string): Date {
	return new Date(`${date}T00:00:00Z`);
}

export function shiftDate(date: string, days: number): string {
	const day = utcDay(date);
	day.setUTCDate(day.getUTCDate() + days);
	return day.toISOString().slice(0, 10);
}

/** The seven calendar days ending today, oldest first. */
export function lastSevenDays(today: string): string[] {
	return Array.from({ length: 7 }, (_, i) => shiftDate(today, i - 6));
}

export function weekdayName(date: string): string {
	return WEEKDAYS[utcDay(date).getUTCDay()] ?? "";
}

export function weekdayLetter(date: string): string {
	return weekdayName(date).charAt(0);
}

/** "Thu", as the check-in's "Best day" shows it. */
export function shortWeekday(date: string): string {
	return weekdayName(date).slice(0, 3);
}

/** "Wednesday 2 Dec" */
export function dayHeading(date: string): string {
	const day = utcDay(date);
	return `${weekdayName(date)} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

/** How full a day's column is (0..1); an unscored day is empty. */
export function columnFill(score: number | null): number {
	if (score === null) return 0;
	return Math.min(1, Math.max(MIN_COLUMN_FILL, score / 100));
}

/** What a screen reader says for one column. */
export function columnLabel(day: ReviewRangeItem): string {
	const name = weekdayName(day.date);
	if (day.score === null) return `${name}, still learning`;
	return day.tier
		? `${name}, ${day.score}, ${day.tier.label}`
		: `${name}, ${day.score}`;
}

export type WeekCard = {
	/** Rounded mean of the scored days among the last seven; null when none is scored. */
	average: number | null;
	/** Rounded mean of the scored days in the 21 days before; null under 7 scored days. */
	usual: number | null;
	/** "+6 points", "−4 points" or "Level"; null without an average or a usual. */
	chip: string | null;
	/** tierForScore(average) from @moosa/shared; null without an average. */
	tier: ScoreTier | null;
	/** The highest score of the seven: short weekday ("Thu") and score; the earliest day wins a tie, as on the server. */
	best: { day: string; score: number } | null;
	/** Days of the seven in the "green" tier, out of the scored days. */
	inRhythm: { count: number; of: number };
};

type Scored = { date: string; score: number };

// A day counts as scored only with both a score and a tier, as on the server.
function scoredOf(days: ReviewRangeItem[]): Scored[] {
	return days.flatMap((d) =>
		d.score === null || d.tier === null
			? []
			: [{ date: d.date, score: d.score }],
	);
}

function roundedMean(xs: Scored[]): number | null {
	if (xs.length === 0) return null;
	return Math.round(xs.reduce((sum, x) => sum + x.score, 0) / xs.length);
}

/** The chip compares the two rounded figures on screen. */
function chipFor(average: number | null, usual: number | null): string | null {
	if (average === null || usual === null) return null;
	const delta = average - usual;
	if (Math.abs(delta) < WEEK_LEVEL_BAND) return "Level";
	return `${delta > 0 ? "+" : "\u2212"}${Math.abs(delta)} points`;
}

/** `days` ascending by date and ending today: the last seven are the week, the rest the usual. */
export function weekCard(days: ReviewRangeItem[]): WeekCard {
	const week = scoredOf(days.slice(-7));
	const before = scoredOf(days.slice(0, Math.max(0, days.length - 7)));
	const average = roundedMean(week);
	const usual =
		before.length < WEEK_TREND_MIN_DAYS ? null : roundedMean(before);
	// Ascending dates, so ">" lets the earliest day win a tie, as the server does.
	let best: Scored | null = null;
	for (const day of week) {
		if (best === null || day.score > best.score) best = day;
	}
	return {
		average,
		usual,
		chip: chipFor(average, usual),
		tier: average === null ? null : tierForScore(average),
		best: best ? { day: shortWeekday(best.date), score: best.score } : null,
		inRhythm: {
			count: week.filter((d) => tierForScore(d.score).key === "green").length,
			of: week.length,
		},
	};
}

export function selectionFor(date: string, today: string): DaySelection {
	if (date === today) return "Today";
	if (date === shiftDate(today, -1)) return "Yesterday";
	return date;
}

export function dateOf(selection: DaySelection, today: string): string {
	if (selection === "Today") return today;
	if (selection === "Yesterday") return shiftDate(today, -1);
	return selection;
}

/**
 * A picked day as it reads today. The screen can stay open past midnight: a
 * date that has left the seven columns goes back to Yesterday, and one that
 * is yesterday or today lights its pill.
 */
export function remapSelection(
	selection: DaySelection,
	today: string,
): DaySelection {
	if (isReviewDay(selection)) return selection;
	if (!lastSevenDays(today).includes(selection)) return "Yesterday";
	return selectionFor(selection, today);
}

export function dayLabel(selection: DaySelection): string {
	return isReviewDay(selection) ? selection : weekdayName(selection);
}

export const WEEK_CHANGE_LINE =
	"Changes count from now on. Your earlier scores are worked out again with the new goal.";
export const WEEK_LAST_GOAL_LINE =
	"Moosa keeps at least one goal. You could adjust this one instead.";
export const WEEK_LEARNING_CHECKIN_LINE =
	"Moosa is still learning your week. Your goals are here whenever you want to look at them.";

/** The Monday of the week the check-in shows: the week that just ended on a Monday. */
export function checkInWeekStart(today: string): string {
	const day = utcDay(today).getUTCDay(); // 0 is Sunday
	const sinceMonday = (day + 6) % 7;
	return shiftDate(today, sinceMonday === 0 ? -7 : -sinceMonday);
}

function shortDate(date: string): string {
	const day = utcDay(date);
	return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

/** "30 Nov to 6 Dec", with ", so far" while the week is still running. */
export function weekRangeLabel(
	start: string,
	end: string,
	complete: boolean,
): string {
	const range = `${shortDate(start)} to ${shortDate(end)}`;
	return complete ? range : `${range}, so far`;
}

/** Sunday from 18:00 through the end of Monday, where the server reviews days. */
export function inCheckInWindow(now: Date): boolean {
	const weekday = utcDay(localDate(now)).getUTCDay();
	if (weekday === 1) return true;
	if (weekday !== 0) return false;
	return Number(formatTime(now.toISOString()).slice(0, 2)) >= 18;
}

export type WeekAnswer = "keep" | "adjust" | "drop";
export type WeekAnswers = Record<string, WeekAnswer>;

/** The Today card shows in the window while some current goal is unanswered. */
export function showWeekCard(
	now: Date,
	goalIds: string[],
	answers: WeekAnswers,
): boolean {
	if (!inCheckInWindow(now)) return false;
	return goalIds.some((id) => answers[id] === undefined);
}

// JSON with every object's keys sorted, so key order never reads as a change.
function stableJson(value: unknown): string {
	return JSON.stringify(value, (_key, v: unknown) =>
		v && typeof v === "object" && !Array.isArray(v)
			? Object.fromEntries(
					Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
						a < b ? -1 : a > b ? 1 : 0,
					),
				)
			: v,
	);
}

/** True only when the goal still exists and its details differ. */
export function goalChanged(before: Goal, now: Goal | undefined): boolean {
	if (now === undefined) return false;
	return stableJson(before) !== stableJson(now);
}

/**
 * The answers the check-in gives by itself: a goal changed in the editor is
 * adjusted, one removed in Settings is dropped. Only unanswered goals count.
 * `before` is what a goal is compared with: the goal as it stood when its
 * answer was last taken back ("Change"), else as the check-in opened.
 */
export function autoAnswers(
	goalIds: string[],
	answers: WeekAnswers,
	current: Goal[],
	before: (goalId: string) => Goal | undefined,
): WeekAnswers {
	const out: WeekAnswers = {};
	for (const goalId of goalIds) {
		if (answers[goalId] !== undefined) continue;
		const now = current.find((g) => g.id === goalId);
		const then = before(goalId);
		if (now === undefined) out[goalId] = "drop";
		else if (then && goalChanged(then, now)) out[goalId] = "adjust";
	}
	return out;
}

export function answerLine(a: WeekAnswer): string {
	if (a === "keep") return "Kept";
	if (a === "adjust") return "Adjusted";
	return "Dropped";
}

export type WeekGoalCard = {
	title: string;
	tag: { label: string; variant: "solid" | "soft" };
	headline: { value: string; unit: string; note: string } | null;
	bar: number | null;
	line: string | null;
};

function tagFor(goal: WeekGoal, complete: boolean): WeekGoalCard["tag"] {
	const { outcome } = goal;
	if (outcome === "held") {
		return { label: complete ? "Held" : "Holding so far", variant: "solid" };
	}
	if (outcome === "slipped") {
		// A swap is a count of choices, so it slips rather than goes over.
		const soFar = goal.kind === "swap" ? "Slipped so far" : "Over so far";
		return { label: complete ? "Slipped" : soFar, variant: "solid" };
	}
	return { label: "No data yet", variant: "soft" };
}

function ratio(part: number, whole: number): number | null {
	return whole > 0 ? part / whole : null;
}

function moneyLike(like: Money, amount: number): Money {
	return { amount: String(amount), currency: like.currency };
}

function cardBody(goal: WeekGoal): Omit<WeekGoalCard, "title" | "tag"> {
	if (goal.kind === "limit_week" || goal.kind === "limit_month") {
		if (goal.outcome === "no_data") {
			return { headline: null, bar: null, line: null };
		}
		const spent = Number(goal.spent.amount);
		const cap = Number(goal.cap.amount);
		const headline = {
			...splitMoney(goal.spent),
			note: `of ${formatMoney(goal.cap)} this ${goal.kind === "limit_week" ? "week" : "month"}`,
		};
		const bar = ratio(spent, Math.max(cap, spent));
		let line: string | null = null;
		if (goal.kind === "limit_week") {
			if (Number(goal.over.amount) > 0) {
				line = `Went over by ${formatMoney(goal.over)}`;
			}
		} else if (goal.outcome === "slipped") {
			line =
				spent > cap
					? `Went over by ${formatMoney(moneyLike(goal.cap, spent - cap))}`
					: `Ahead of an even pace, which is ${formatMoney(goal.evenPace)} by now`;
		}
		return { headline, bar, line };
	}
	if (goal.kind === "limit_day") {
		if (goal.outcome === "no_data") {
			return { headline: null, bar: null, line: null };
		}
		return {
			headline: {
				value: String(goal.daysHeld),
				unit: `of ${goal.daysCounted} days`,
				note: `within ${formatMoney(goal.cap)} a day`,
			},
			bar: ratio(goal.daysHeld, goal.daysCounted),
			line: null,
		};
	}
	if (goal.kind === "swap") {
		// No choices yet: "0 of 0" says nothing, so the tag speaks alone.
		if (goal.outcome === "no_data") {
			return { headline: null, bar: null, line: null };
		}
		const total = goal.preferCount + goal.avoidCount;
		return {
			headline: {
				value: String(goal.preferCount),
				unit: `of ${total}`,
				note: `times you chose ${readableKeys(goal.prefer)}`,
			},
			bar: ratio(goal.preferCount, total),
			line: null,
		};
	}
	return {
		headline: {
			...splitMoney(goal.target),
			note: `${goal.every ? `this ${goal.every}, ` : ""}by ${formatDate(goal.by)}`,
		},
		bar: null,
		line: "Moosa can't see your savings yet.",
	};
}

/** One goal's card in the check-in, worded and measured. */
export function weekGoalCard(goal: WeekGoal, complete: boolean): WeekGoalCard {
	return {
		title: capitalise(goal.label),
		tag: tagFor(goal, complete),
		...cardBody(goal),
	};
}

/** The secure-store key: one per user, holding one week. */
export function weekAnswersStoreKey(userId: string): string {
	return `week-checkin.${userId}`;
}

export function serializeWeekAnswers(
	start: string,
	answers: WeekAnswers,
): string {
	return JSON.stringify({ start, answers });
}

/** Answers saved for this week; anything stale, broken or unknown is dropped. */
export function parseWeekAnswers(
	raw: string | null,
	start: string,
): WeekAnswers {
	if (raw === null) return {};
	try {
		const value = JSON.parse(raw) as { start?: unknown; answers?: unknown };
		if (value.start !== start) return {};
		if (!value.answers || typeof value.answers !== "object") return {};
		const out: WeekAnswers = {};
		for (const [id, answer] of Object.entries(value.answers)) {
			if (answer === "keep" || answer === "adjust" || answer === "drop") {
				out[id] = answer;
			}
		}
		return out;
	} catch {
		return {};
	}
}
