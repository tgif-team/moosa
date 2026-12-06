/**
 * Plans the next 7 days of nudges before the decision (#272). Pure.
 *
 * A pattern with a usual weekday and time that works against an active goal
 * (P4: unless marked fine) gets a nudge LEAD_MIN before its usual time, with
 * up to two cheaper places near where the usual purchase happens (P3: the
 * shop's own spot from places.json, never the user's position). The phone
 * schedules the result as local notifications and asks again on every open,
 * so today's plan also reads today's purchases and choices: a nudge already
 * answered, or made moot by an on-goal meal, is cancelled.
 */

import {
	categoryLabel,
	type Goal,
	type Money,
	type Pattern,
	type PlannedNotification,
} from "@moosa/shared";
import { looksLikePerson } from "../categorise/names";
import { formatMoney } from "../money";
import {
	localDay,
	longDays,
	type SimilarEvent,
	shiftDay,
	weekdayOf,
} from "../patterns/similar";
import {
	type Alternative,
	PLACES,
	type Place,
	type Position,
	pickAlternatives,
	SPOTS,
	type Spot,
	spotFor,
} from "./alternatives";
import {
	applySequence,
	EVENING_AT,
	QUIET_FROM_MIN,
	QUIET_UNTIL_MIN,
} from "./sequence";

export const LEAD_MIN = 45;
export const HORIZON_DAYS = 7;
/** A food purchase this close before the window means they already ate. */
export const ATE_WITHIN_MIN = 180;
/** Spending a savings goal is set against (P4). */
export const DISCRETIONARY = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"bars",
	"shopping",
	"entertainment",
	"coffee",
]);
const FOOD = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"canteen",
]);
const FOOD_KINDS = [
	"canteen",
	"bakery",
	"grocery",
	"fast_food",
	"restaurant",
] as const;
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
const WEEKDAY_NAMES = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

export type PlanPurchase = {
	category: string | null;
	merchantName: string | null;
	merchantRaw: string;
	amount: string;
	occurredAt: Date;
};

export type PlanChoice = {
	patternId: string;
	choice: "going" | "fine";
	placeName: string | null;
	at: Date;
	/** Set when a purchase at the place came in: what it kept. */
	kept?: Money | null;
};

export type PlanInput = {
	now: Date;
	/** Shown patterns: "fine" and "not me" are already left out. */
	patterns: Pattern[];
	goals: Goal[];
	/** Purchases from the start of today. */
	today: PlanPurchase[];
	/** Choices made today. */
	choices: PlanChoice[];
	/** Calendar events in the horizon, to skip a weekday that is not long this time. */
	events: SimilarEvent[];
	places?: Place[];
	spots?: Spot[];
};

/** Budapest wall clock on a local date to an instant. */
export function localInstant(date: string, time: string): Date {
	const guess = new Date(`${date}T${time}:00Z`);
	const offset = new Intl.DateTimeFormat("en-US", {
		timeZone: "Europe/Budapest",
		timeZoneName: "longOffset",
	})
		.formatToParts(guess)
		.find((p) => p.type === "timeZoneName")
		?.value.replace("GMT", "");
	return new Date(`${date}T${time}:00${offset || "+00:00"}`);
}

/** "Japan trip next summer" → "your Japan trip"; keeps the user's own words. */
export function goalShort(words: string): string {
	const core = words
		.trim()
		.replace(/^(save|saving|put money)( up)? (for|toward|towards)\s+/i, "")
		.replace(/^(a|an|the|my)\s+/i, "")
		.replace(
			/\s+(next|this|by|in|before)\s+(summer|winter|spring|autumn|fall|year|month|week|\d.*)$/i,
			"",
		)
		.trim();
	return `your ${core || words.trim()}`;
}

/**
 * The goal this pattern works against (P4): the goal that covers it, else a
 * savings goal when it is spending a savings goal is set against.
 */
export function conflictingGoal(pattern: Pattern, goals: Goal[]): Goal | null {
	const covering = goals.find((g) => g.id === pattern.coveredByGoalId);
	if (covering) return covering;
	if (!DISCRETIONARY.has(pattern.category)) return null;
	return goals.find((g) => g.type === "save_toward") ?? null;
}

const money = (amount: number, currency: string): Money => ({
	amount: String(Math.max(0, Math.round(amount))),
	currency,
});

// Non-breaking spaces: the lock screen never wraps "1 199 Ft" mid-number.
const ft = (m: Money) =>
	formatMoney(Number(m.amount), m.currency).replace(/ /g, "\u00a0");

export type NudgeWindow = {
	pattern: Pattern;
	goal: Goal;
	/** When the usual purchase happens. */
	at: Date;
	spot: Spot | null;
	places: (Alternative & { saves: Money; place: Place })[];
};

/**
 * The usual place's own name, or the category's. A shop name that reads like
 * a person's is never said (#199): not on the lock screen, not to the AI.
 */
export const usualName = (p: Pattern) =>
	p.shop && !looksLikePerson(p.shop)
		? p.shop
		: categoryLabel(p.category).toLowerCase();

/** The places for one window, best first; [] when none is cheaper. */
export function placesFor(
	pattern: Pattern,
	goals: Goal[],
	at: Date,
	places: Place[] = PLACES,
	spots: Spot[] = SPOTS,
): { spot: Spot | null; places: NudgeWindow["places"] } {
	const spot = pattern.shop ? spotFor(pattern.shop, spots) : null;
	const position: Position | null = spot
		? { lat: spot.lat, lng: spot.lng }
		: null;
	const picked = pickAlternatives({
		at,
		position,
		usualCategory: pattern.category,
		usualCost: pattern.usualCost,
		placeType: "other",
		goals,
		recentMerchants: [],
		kinds: FOOD_KINDS,
		places,
	});
	const usual = Number(pattern.usualCost.amount);
	return {
		spot,
		places: picked.flatMap((alt) => {
			const place = places.find((p) => p.id === alt.placeId);
			if (!place) return [];
			return [
				{
					...alt,
					place,
					saves: money(usual - Number(alt.price.amount), alt.price.currency),
				},
			];
		}),
	};
}

/** The windows of one pattern in the horizon, from the start of today. */
function windowsOf(
	input: PlanInput,
	pattern: Pattern,
	goal: Goal,
): NudgeWindow[] {
	const w = pattern.window;
	if (!w) return [];
	const today = localDay(input.now);
	const long = longDays(input.events);
	const booked = new Set(
		input.events
			.filter((e) => e.kind === "class")
			.map((e) => localDay(e.startsAt)),
	);
	const out: NudgeWindow[] = [];
	for (let d = 0; d < HORIZON_DAYS; d++) {
		const date = shiftDay(today, d);
		if (WEEKDAYS[weekdayOf(date)] !== w.weekday) continue;
		// A long-day pattern on a day the calendar says is not long: no nudge.
		// With nothing on the calendar that day, the weekly rhythm decides.
		if (
			pattern.situation.kind === "long_weekday" &&
			booked.has(date) &&
			!long.has(date)
		)
			continue;
		const at = localInstant(date, w.time);
		const { spot, places } = placesFor(
			pattern,
			input.goals,
			at,
			input.places,
			input.spots,
		);
		if (!places.length) continue;
		out.push({ pattern, goal, at, spot, places });
	}
	return out;
}

/** Today's window is cancelled when the moment has passed, one way or another. */
function cancelledToday(input: PlanInput, win: NudgeWindow): boolean {
	if (localDay(win.at) !== localDay(input.now)) return false;
	if (input.choices.some((c) => c.patternId === win.pattern.id)) return true;
	const before = input.today.filter((t) => t.occurredAt <= win.at);
	// It already happened today.
	if (before.some((t) => t.category === win.pattern.category)) return true;
	// An on-goal meal shortly before the window: they already ate.
	return before.some(
		(t) =>
			FOOD.has(t.category ?? "") &&
			t.category !== win.pattern.category &&
			win.at.getTime() - t.occurredAt.getTime() <= ATE_WITHIN_MIN * 60_000,
	);
}

export function nudgeTitle(win: NudgeWindow): string {
	return `Before ${usualName(win.pattern)} today?`;
}

/**
 * Lock-screen words: the two places with price and walk, and what either
 * keeps for the goal. Numbers only from the places list; never a guilt word.
 */
export function nudgeBody(win: NudgeWindow): string {
	const [a, b] = win.places;
	if (!a) return "";
	const line = (p: NudgeWindow["places"][number]) =>
		`${p.name}, ${p.walkMinutes} min walk, ${ft(p.price)}`;
	const keep = win.places.reduce(
		(min, p) => Math.min(min, Number(p.saves.amount)),
		Number(a.saves.amount),
	);
	const goalLine =
		win.goal.type === "save_toward"
			? `Either keeps ${ft(money(keep, a.saves.currency))} for ${goalShort(win.goal.originalWords)}.`
			: `Either is ${ft(money(keep, a.saves.currency))} less than usual.`;
	// One place per line: the lock screen shows three lines when expanded.
	return [line(a), ...(b ? [line(b)] : []), goalLine].join("\n");
}

/**
 * The local time ("16:39") a pattern's nudge fires on its weekday, or null
 * when it never would: no usual weekday and time, no goal it works against,
 * or a moment inside quiet hours. Shown on the pattern card (Your days).
 */
export function nudgeTimeOf(pattern: Pattern, goals: Goal[]): string | null {
	const w = pattern.window;
	if (!w || !conflictingGoal(pattern, goals)) return null;
	const [h = 0, m = 0] = w.time.split(":").map(Number);
	const minutes = (((h * 60 + m - LEAD_MIN) % 1440) + 1440) % 1440;
	if (minutes >= QUIET_FROM_MIN || minutes < QUIET_UNTIL_MIN) return null;
	const two = (n: number) => String(n).padStart(2, "0");
	return `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

export const cardUrl = (patternId: string, at: Date) =>
	`/nudge/${patternId}?at=${encodeURIComponent(at.toISOString())}`;

export function nudgeNotification(win: NudgeWindow): PlannedNotification {
	return {
		id: `nudge:${win.pattern.id}:${localDay(win.at)}`,
		kind: "nudge",
		fireAt: new Date(win.at.getTime() - LEAD_MIN * 60_000).toISOString(),
		title: nudgeTitle(win),
		body: nudgeBody(win),
		url: cardUrl(win.pattern.id, win.at),
		patternId: win.pattern.id,
	};
}

/** The evening line: only on a day with a choice to say something true about. */
function eveningLine(input: PlanInput): PlannedNotification | null {
	const choice = [...input.choices]
		.filter((c) => c.choice === "going" && c.placeName)
		.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
	if (!choice?.placeName) return null;
	const today = localDay(input.now);
	const goal = input.goals.find((g) => g.type === "save_toward");
	const body = choice.kept
		? `You picked ${choice.placeName} today. ${ft(choice.kept)} stayed with ${goal ? goalShort(goal.originalWords) : "you"}.`
		: `Did ${choice.placeName} work out? Pay there and Moosa counts what it kept.`;
	return {
		id: `evening:${today}`,
		kind: "evening",
		fireAt: localInstant(today, EVENING_AT).toISOString(),
		title: choice.kept
			? "Nice pick"
			: `${WEEKDAY_NAMES[weekdayOf(today)]}, wrapped up`,
		body,
		url: "/",
		patternId: null,
	};
}

/** Every window in the horizon, before the sequence rules. */
export function nudgeWindows(input: PlanInput): NudgeWindow[] {
	return input.patterns.flatMap((pattern) => {
		const goal = conflictingGoal(pattern, input.goals);
		return goal ? windowsOf(input, pattern, goal) : [];
	});
}

export function planNudges(input: PlanInput): PlannedNotification[] {
	const all: PlannedNotification[] = nudgeWindows(input)
		.filter((w) => !cancelledToday(input, w))
		.map(nudgeNotification);
	const evening = eveningLine(input);
	if (evening) all.push(evening);
	const candidates = all.map((n) => ({ ...n, fireAt: new Date(n.fireAt) }));
	// What would already have fired today still counts toward the day.
	const now = input.now.getTime();
	const allowed = applySequence(candidates);
	return allowed
		.filter((n) => n.fireAt.getTime() > now)
		.map((n) => ({ ...n, fireAt: n.fireAt.toISOString() }));
}
