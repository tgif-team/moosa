import {
	type Goal,
	type GoalProgress,
	type GoalState,
	goalPurpose,
	goalSubjectWords,
	type Money,
} from "@moosa/shared";

// What a goal card on the Goals tab says (#240), with no app imports so the
// tests can load it. Every number comes from GET /api/goals/progress; this
// only words it.

export type Tone = "good" | "okay" | "low";

const NBSP = " ";
const group = (n: number) =>
	String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+$)/g, NBSP);

/** "6 500 Ft"; other currencies as "12 EUR". */
export function money(amount: number, currency = "HUF"): string {
	const sign = amount < 0 ? "-" : "";
	return currency === "HUF"
		? `${sign}${group(amount)}${NBSP}Ft`
		: `${sign}${group(amount)}${NBSP}${currency}`;
}

const n = (m: Money) => Number(m.amount);
const show = (m: Money) => money(n(m), m.currency);

export const STATE_WORDS: Record<GoalState, string> = {
	on_track: "On track",
	close: "Close",
	over: "Over",
	behind: "Behind",
	learning: "Learning",
};

export const STATE_TONE: Record<GoalState, Tone | null> = {
	on_track: "good",
	close: "okay",
	over: "low",
	behind: "okay",
	learning: null,
};

const PERIOD_WORD = { day: "today", week: "this week", month: "this month" };

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (date: string) => ({
	d: Number(date.slice(8, 10)),
	m: Number(date.slice(5, 7)) - 1,
});

/** "1 July"; with the year when it is not this one. */
export function longDate(date: string, today: string): string {
	const { d, m } = parts(date);
	const y = date.slice(0, 4);
	return y === today.slice(0, 4)
		? `${d} ${MONTHS[m]}`
		: `${d} ${MONTHS[m]} ${y}`;
}

/** A purchase's day and time in Budapest: "Thu 22:17". */
export function whenLabel(at: string): string {
	const local = new Date(at);
	const f = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Europe/Budapest",
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).formatToParts(local);
	const get = (t: string) => f.find((p) => p.type === t)?.value ?? "";
	const day = DAYS.find((x) => x === get("weekday")) ?? get("weekday");
	return `${day} ${get("hour")}:${get("minute")}`;
}

/** The trend bar's label: the week's first day ("2 Nov"), then only the day. */
export function trendLabel(start: string, first: boolean): string {
	const { d, m } = parts(start);
	return first ? `${d} ${SHORT[m]}` : String(d);
}

type Limit = Extract<Goal, { type: "limit" }>;
type LimitProgress = Extract<GoalProgress, { type: "limit" }>;
type SaveGoal = Extract<Goal, { type: "save_toward" }>;
type SaveProgress = Extract<GoalProgress, { type: "save_toward" }>;
type SwapGoal = Extract<Goal, { type: "swap" }>;
type SwapProgress = Extract<GoalProgress, { type: "swap" }>;

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function limitText(goal: Limit, p: LimitProgress) {
	const subject =
		goal.subject === "other" ? null : goalSubjectWords(goal.subject);
	const cap = n(p.cap);
	const spent = n(p.period.spent);
	const cur = p.cap.currency;
	const room = cap - spent;
	const daysLeft = p.days - p.todayIndex;
	const fresh =
		goal.period === "week"
			? "A new week starts on Monday."
			: goal.period === "month"
				? "A new month starts on the 1st."
				: "Tomorrow starts fresh.";
	let why: string;
	if (goal.cut && goal.usual)
		why = `${show(goal.cut)} less than your usual ${show(goal.usual)}`;
	else if (p.usual)
		why = `You usually spend about ${money(Math.round(n(p.usual) / 100) * 100, cur)} a ${goal.period}`;
	else why = "Moosa is still learning what's usual for you";
	return {
		label: `${subject ? capital(subject) : "Spending"} · ${PERIOD_WORD[goal.period]}`,
		title: `Up to ${show(p.cap)} a ${goal.period}`,
		why,
		big: room < 0 ? `${money(-room, cur)} over` : `${money(room, cur)} left`,
		of: `${money(spent, cur)} of ${show(p.cap)}`,
		hint:
			room < 0
				? fresh
				: daysLeft > 1 && goal.period !== "day"
					? `About ${money(Math.floor(room / daysLeft / 100) * 100, cur)} a day keeps you under.`
					: null,
		/** 0..1 of the bar; an overspent bar is full. */
		fill: cap > 0 ? Math.min(1, spent / cap) : 1,
		/** 0..1, the middle of today on the bar. */
		today: (p.todayIndex + 0.5) / p.days,
	};
}

export function saveText(goal: SaveGoal, p: SaveProgress, today: string) {
	const purpose = goalPurpose(goal.originalWords);
	const target = n(p.target);
	const saved = p.saved ? n(p.saved) : null;
	return {
		label: `Saving · by ${longDate(p.by, today)}`,
		title: purpose ?? `${show(p.target)} saved`,
		big:
			saved === null
				? show(p.target)
				: `${money(saved, p.target.currency)} of ${show(p.target)}`,
		hint:
			saved !== null && saved >= target
				? "You've reached it."
				: `About ${show(p.perWeek)} a week gets you there.`,
		aside:
			n(p.perDay) > 0
				? `Safe to spend already sets aside ${show(p.perDay)} a day for it.`
				: null,
		untracked:
			saved === null
				? "Moosa counts it once you move money to a savings pocket."
				: null,
		fill: saved === null || target <= 0 ? 0 : Math.min(1, saved / target),
	};
}

export function swapText(goal: SwapGoal, p: SwapProgress) {
	const times = (k: number) => (k === 1 ? "once" : `${k} times`);
	return {
		label: "Swap · this week",
		title: capital(`${goal.prefer} instead of ${goal.avoid}`),
		why: capital(goal.situation),
		big:
			p.avoided + p.preferred === 0
				? "Nothing yet this week"
				: `${capital(goal.prefer)} ${times(p.preferred)}, ${goal.avoid} ${times(p.avoided)}`,
		today: (p.todayIndex + 0.5) / p.days,
	};
}

/** Bar heights 0..1 for the trend, against the biggest week or the limit. */
export function trendHeights(p: LimitProgress) {
	const all = [...p.trend.map((t) => n(t.spent)), n(p.period.spent)];
	const top = Math.max(n(p.cap), ...all, 1);
	return {
		bars: all.map((v) => v / top),
		cap: n(p.cap) / top,
	};
}

/** What Moosa is told the user is looking at when they tap Adjust. */
export function adjustLabel(goal: Goal): string {
	if (goal.type === "limit")
		return `Goal: ${goal.subject === "other" ? "spending" : goalSubjectWords(goal.subject)}, up to ${show(goal.cap)} a ${goal.period}`;
	if (goal.type === "swap")
		return `Goal: ${goal.prefer} instead of ${goal.avoid}`;
	return `Goal: ${goalPurpose(goal.originalWords) ?? "saving"}, ${show(goal.target)}`;
}
