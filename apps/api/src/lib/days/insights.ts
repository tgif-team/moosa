/**
 * "What your days do to your money" (#268): at most three cards, each with
 * a number that matters, the goal it touches and one action. The facts,
 * figures, goals and actions are rules; the shown words (title, detail,
 * button, question) are the model's, kept per set of facts. Without the
 * model a card keeps plain rule words.
 *
 * Candidates, ranked by money at stake a week:
 * - busy against free days (`compareDays`);
 * - patterns the user has not set aside (problem or not yet answered);
 * - what the user added themselves (events not in their calendar, purchases
 *   typed in by hand).
 *
 * Privacy: anything read from the calendar (the comparison, a pattern found
 * with the calendar, titles of added events) reaches the model only with
 * "Let the AI read your calendar" on; shop names only with "Let the AI read
 * your purchase details" on (words holding a digit dropped); people's names
 * never.
 */

import {
	categoryWords,
	type DayComparison,
	type DayInsight,
	type DayInsightsResponse,
	type Goal,
	type Pattern,
	type PrivacySettings,
} from "@moosa/shared";
import { z } from "zod";
import { askOrNull, type SeamDeps } from "../llm-seam";
import { formatMoney } from "../money";
import { patternService } from "../patterns/default";
import { LOOKBACK_DAYS, localDay, shiftDay } from "../patterns/similar";
import { todayIn } from "../review/dates";
import { BANNED_WORDS, inventedNumber } from "../review/insight";
import { loadRawWindow, type RawWindow } from "../review/load";
import { goalPhrases, matchGoals } from "../score/match";
import { privacySettings } from "../settings";
import {
	type Added,
	groupAddedEvents,
	loadAdded,
	normaliseTitle,
	sumAddedPurchases,
	WEEK_DAYS,
} from "./added";
import { BUSY_HOURS, compareDays, FOOD_OUT } from "./compare";
import { maskNames, peopleNames, SOMEONE, safeMerchant } from "./people";
import { dbWritings, type WritingStore, writtenFor } from "./writings";

export const INSIGHTS_MAX = 3;
export const INSIGHTS_TIMEOUT_MS = 8000;
/** Days ahead a plan action may point at (the window holds 3). */
const AHEAD_DAYS = 3;
const HOUR = 3_600_000;

type Action = DayInsight["action"];

/** What a card rests on; `words` is what the model may read about it. */
export type InsightFact = {
	id: string;
	/** Money at stake a week, for ranking. */
	stake: number;
	figure: string;
	unit: string;
	goal: DayInsight["goal"];
	action: Action;
	dates: string[];
	/** Null when nothing about it may reach the model (a switch is off). */
	words: Record<string, unknown> | null;
	rule: { title: string; detail: string; label: string; question?: string };
};

const times = (r: number) => `${Number.isInteger(r) ? r : r.toFixed(1)}×`;
const money = (m: { amount: string; currency: string }) =>
	formatMoney(Number(m.amount), m.currency);
const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const cut = (s: string, n: number) =>
	s.length <= n ? s : `${s.slice(0, n - 1)}…`;

const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];
const weekdayOf = (date: string) =>
	WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()] as string;
const WEEKDAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "tomorrow", or the weekday. */
const dayWords = (date: string, today: string) =>
	date === shiftDay(today, 1) ? "tomorrow" : weekdayOf(date);

/** Booked hours on each of the next days, from timed events. */
export function hoursAhead(
	raw: Pick<RawWindow, "events">,
	today: string,
): Map<string, number> {
	const last = shiftDay(today, AHEAD_DAYS);
	const hours = new Map<string, number>();
	for (const e of raw.events) {
		if (e.kind !== "class") continue;
		const day = localDay(e.startsAt);
		if (day <= today || day > last) continue;
		hours.set(
			day,
			(hours.get(day) ?? 0) +
				(e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
		);
	}
	return hours;
}

const goalOf = (g: Goal) => ({ id: g.id, words: cut(g.originalWords, 80) });

/** Words that say the same aim: "gym" and "get fit". */
const FAMILIES = [
	[
		"gym",
		"fit",
		"fitness",
		"workout",
		"training",
		"train",
		"run",
		"running",
		"sport",
		"yoga",
		"swim",
		"edzes",
		"edzeni",
		"futas",
		"konditerem",
	],
	["read", "reading", "study", "learn", "library", "tanulas"],
	["cook", "cooking", "lunch", "meal", "home"],
];
const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const wordsOf = (s: string) =>
	fold(s)
		.split(/[^\p{L}\p{N}]+/u)
		.filter((w) => w.length >= 3);

/** The goal an added event's title speaks to, by its words or a word family. */
export function goalForTitle(title: string, goals: Goal[]): Goal | null {
	const t = new Set(wordsOf(title));
	for (const g of goals) {
		const words = wordsOf(g.originalWords);
		if (words.some((w) => w.length >= 4 && t.has(w))) return g;
		if (
			FAMILIES.some(
				(f) => f.some((w) => t.has(w)) && f.some((w) => words.includes(w)),
			)
		)
			return g;
	}
	return null;
}

/** The goal that eating out (food) or all everyday spending touches. */
function goalForGroup(group: "food" | "all", goals: Goal[]): Goal | null {
	const phrases = goalPhrases(goals);
	for (const g of goals) {
		const sides = [
			phrases.get(`${g.id}:subject`),
			phrases.get(`${g.id}:avoid`),
		].filter(Boolean);
		if (
			sides.some((p) => [...(p?.categories ?? [])].some((c) => FOOD_OUT.has(c)))
		)
			return g;
	}
	if (group === "food") return null;
	return goals.find((g) => g.type === "save_toward") ?? null;
}

/** The goal a pattern's spending falls in: the one covering it, else by its purchases. */
function goalForPattern(p: Pattern, goals: Goal[]): Goal | null {
	if (p.coveredByGoalId) {
		const g = goals.find((x) => x.id === p.coveredByGoalId);
		if (g) return g;
	}
	const phrases = goalPhrases(goals);
	for (const day of p.evidence)
		for (const t of day.transactions) {
			const hit = [...matchGoals(t, goals, phrases).keys()][0];
			const g = hit ? goals.find((x) => x.id === hit) : undefined;
			if (g) return g;
		}
	return null;
}

/** The next day ahead the pattern's situation falls on, if the window shows one. */
function patternDayAhead(
	p: Pattern,
	today: string,
	hours: Map<string, number>,
	raw: Pick<RawWindow, "events">,
): string | null {
	const s = p.situation;
	for (let i = 1; i <= AHEAD_DAYS; i++) {
		const date = shiftDay(today, i);
		const wd = WEEKDAY_KEYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
		const booked = hours.get(date) ?? 0;
		if (s.weekday && s.weekday !== wd) continue;
		switch (s.kind) {
			case "weekday":
				return date;
			case "long_weekday":
			case "long_day":
			case "late_day":
				if (booked >= 5) return date;
				break;
			case "deadline":
			case "before_deadline": {
				const due = raw.events.some(
					(e) =>
						e.kind === "deadline" &&
						(localDay(e.startsAt) === date ||
							(s.kind === "before_deadline" &&
								localDay(e.startsAt) === shiftDay(date, 1))),
				);
				if (due) return date;
				break;
			}
			default:
				break;
		}
	}
	return null;
}

/** What to plan instead on that day: something from home, else the usual spend on purpose. */
function planFor(category: string, usual: number) {
	if (FOOD_OUT.has(category)) return { title: "Pack lunch", amount: 0 };
	if (category === "coffee") return { title: "Coffee from home", amount: 0 };
	return { title: cut(upFirst(categoryWords(category)), 60), amount: usual };
}

const toMoney = (amount: number, currency: string) => ({
	amount: currency === "HUF" ? String(Math.round(amount)) : amount.toFixed(2),
	currency,
});

export type InsightInput = {
	today: string;
	raw: RawWindow;
	comparisons: DayComparison[];
	patterns: Pattern[];
	goals: Goal[];
	added: Added;
	privacy: PrivacySettings;
	names: string[];
};

/** Every candidate card from the rules, best first, at most INSIGHTS_MAX. */
export function insightFacts(input: InsightInput): InsightFact[] {
	const { today, raw, goals, privacy, names } = input;
	const tomorrow = shiftDay(today, 1);
	const hours = hoursAhead(raw, today);
	const out: InsightFact[] = [];

	// Busy against free days: the food line says more than the total when both hold.
	const c = input.comparisons[0];
	if (c) {
		const [hi, lo] = c.higher === "busy" ? [c.busy, c.free] : [c.free, c.busy];
		const gap = Number(hi.perDay.amount) - Number(lo.perDay.amount);
		const busyAhead =
			c.higher === "busy"
				? [...hours]
						.filter(([, h]) => h >= BUSY_HOURS)
						.map(([d]) => d)
						.sort()[0]
				: undefined;
		const goal = goalForGroup(c.group, goals);
		const food = c.group === "food";
		const action: Action = busyAhead
			? {
					type: "plan",
					label: "Add to the plan",
					date: busyAhead,
					title: "Pack lunch",
					amount: toMoney(0, hi.perDay.currency),
				}
			: { type: "open_day", label: "Plan tomorrow", date: tomorrow };
		const side = c.higher === "busy" ? "busy" : "free";
		const aheadHours = busyAhead
			? Math.round((hours.get(busyAhead) ?? 0) * 10) / 10
			: null;
		out.push({
			id: c.id,
			stake: (gap * hi.days * 7) / LOOKBACK_DAYS,
			figure: times(c.ratio),
			unit: food ? `on eating out, ${side} days` : `on ${side} days`,
			goal: goal ? goalOf(goal) : null,
			action,
			dates: hi.dates.slice(0, 14),
			words: privacy.aiUsesCalendar
				? {
						kind: "busy_against_free_days",
						what: food ? "eating out and delivery" : "everyday spending",
						busyMeans: `${BUSY_HOURS} or more hours booked`,
						higher: `${side} days`,
						ratio: times(c.ratio),
						perDay: { [side]: money(hi.perDay), other: money(lo.perDay) },
						days: { busy: c.busy.days, free: c.free.days },
						comingDay: busyAhead
							? {
									day: dayWords(busyAhead, today),
									hoursBooked: aheadHours,
								}
							: null,
						goal: goal?.originalWords ?? null,
						action:
							action.type === "plan"
								? `add "${action.title}" to ${dayWords(action.date, today)}'s plan`
								: "open tomorrow's plan",
					}
				: null,
			rule: {
				title: `${upFirst(side)} days cost you ${times(c.ratio)}${food ? " on eating out" : ""}.`,
				detail: busyAhead
					? `About ${money(hi.perDay)} a day against ${money(lo.perDay)}. ${upFirst(dayWords(busyAhead, today))} has ${aheadHours} h booked.`
					: `About ${money(hi.perDay)} a day against ${money(lo.perDay)}.`,
				label: action.label,
			},
		});
	}

	// Patterns the user has not set aside, biggest weekly cost first.
	const open = input.patterns
		.filter((p) => p.verdict !== "fine" && p.verdict !== "not_me")
		.filter((p) => Number(p.weeklyCost.amount) > 0)
		.sort((a, b) => Number(b.weeklyCost.amount) - Number(a.weeklyCost.amount))
		.slice(0, 2);
	for (const p of open) {
		const goal = goalForPattern(p, goals);
		const words = categoryWords(p.category);
		const ahead = patternDayAhead(p, today, hours, raw);
		const plan = planFor(p.category, Number(p.usualCost.amount));
		const question = `What could I do about ${words} on ${p.situation.label}?`;
		const action: Action = ahead
			? {
					type: "plan",
					label: "Add to the plan",
					date: ahead,
					title: plan.title,
					amount: toMoney(plan.amount, p.usualCost.currency),
				}
			: { type: "ask", label: "Ask Moosa", question };
		const calendarMade = p.uses.includes("calendar");
		const shop = privacy.aiUsesPurchaseDetails
			? (() => {
					const t = p.evidence[0]?.transactions[0];
					return t
						? safeMerchant(t.merchantName ?? t.merchantRaw, names)
						: null;
				})()
			: null;
		out.push({
			id: `pattern:${p.id}`,
			stake: Number(p.weeklyCost.amount),
			figure: money(p.weeklyCost),
			unit: "a week",
			goal: goal ? goalOf(goal) : null,
			action,
			dates: p.evidence.map((e) => e.date),
			words:
				calendarMade && !privacy.aiUsesCalendar
					? null
					: {
							kind: "pattern",
							spending: words,
							situation: p.situation.label,
							count: `${p.matched} of the last ${p.of} ${p.situation.label}`,
							usualCost: money(p.usualCost),
							weeklyCost: money(p.weeklyCost),
							userAnswer:
								p.verdict === "none"
									? "not answered yet"
									: "wants to change it",
							shop: shop && shop !== SOMEONE ? shop : null,
							goal: goal?.originalWords ?? null,
							action:
								action.type === "plan"
									? `add "${action.title}" to ${dayWords(action.date, today)}'s plan`
									: "ask Moosa about it",
						},
			rule: {
				title: `${upFirst(words)} on ${p.situation.label}.`,
				detail: `${p.matched} of your last ${p.of} ${p.situation.label}, about ${money(p.weeklyCost)} a week.`,
				label: action.label,
				question,
			},
		});
	}

	// What the user added: events not in their calendar, purchases typed in.
	const weekFrom = shiftDay(today, -(WEEK_DAYS - 1));
	const group = groupAddedEvents(input.added.events, today).find(
		(g) => g.week >= 2,
	);
	if (group) {
		const goal = goalForTitle(group.title, goals);
		const title = maskNames(group.title, names);
		const question = `What do the things I added this week say about my days?`;
		out.push({
			id: `added:${normaliseTitle(group.title).slice(0, 40)}`,
			stake: 0,
			figure: String(group.week),
			unit: "added this week",
			goal: goal ? goalOf(goal) : null,
			action: { type: "ask", label: "Ask Moosa", question },
			dates: group.dates.filter((d) => d >= weekFrom),
			words: {
				kind: "added_events",
				what: privacy.aiUsesCalendar ? title : "an event",
				thisWeek: group.week,
				last30Days: group.month,
				note: "the user added these themselves; they were not in a connected calendar",
				goal: goal?.originalWords ?? null,
				action: "ask Moosa about it",
			},
			rule: {
				title: `You added “${cut(group.title, 40)}” ${group.week} times this week.`,
				detail: "It wasn't in your calendar.",
				label: "Ask Moosa",
				question,
			},
		});
	}
	const typed = sumAddedPurchases(input.added.purchases, weekFrom, today);
	if (typed && typed.count >= 2) {
		const total = formatMoney(typed.total, typed.currency);
		const question =
			"What do the purchases I added by hand this week tell you?";
		const whats = privacy.aiUsesPurchaseDetails
			? typed.whats
					.slice(0, 3)
					.map((w) => safeMerchant(w, names))
					.filter((w): w is string => Boolean(w) && w !== SOMEONE)
			: [];
		out.push({
			id: "added:purchases",
			stake: typed.total,
			figure: total,
			unit: "added by hand this week",
			goal: null,
			action: { type: "ask", label: "Ask Moosa", question },
			dates: typed.dates,
			words: {
				kind: "added_purchases",
				count: typed.count,
				total,
				what: whats,
				note: "the user typed these in themselves; the bank did not show them",
				action: "ask Moosa about it",
			},
			rule: {
				title: `You added ${typed.count} purchases by hand this week.`,
				detail: `${total} in all.`,
				label: "Ask Moosa",
				question,
			},
		});
	}

	return out
		.map((f, i) => ({ f, i }))
		.sort((a, b) => b.f.stake - a.f.stake || a.i - b.i)
		.map(({ f }) => f)
		.slice(0, INSIGHTS_MAX);
}

const TASK = [
	"Write the words for cards on what the user's days do to their money. Each card comes with facts from Moosa's rules: do not add any fact.",
	"For each card write: `title`, one sentence (max 12 words) with the point in plain words; `detail`, one sentence (max 22 words) with the evidence or what it means for the coming day and the goal when there is one; `label`, the button (2 to 4 words) that does the card's action; `question`, for an action that asks Moosa, the question the user would ask, first person (max 15 words), else null.",
	"Use only numbers that appear in the card's facts, written the same way. Say 'you could', never 'you should'. No guilt, no diet or body talk, no exclamation marks, no emoji, no middle dots.",
	'Keep each card\'s `id`. Return JSON {"cards": [{"id": "...", "title": "...", "detail": "...", "label": "...", "question": "..." | null}]}.',
].join("\n");

const modelSchema = z.object({
	cards: z.array(
		z.object({
			id: z.string(),
			title: z.string(),
			detail: z.string(),
			label: z.string(),
			question: z.string().nullable(),
		}),
	),
});

type Words = {
	title: string;
	detail: string;
	label: string;
	question?: string;
};

function clean(raw: string | null | undefined, max: number, facts: unknown) {
	const text = raw?.replace(/\s+/g, " ").trim();
	if (!text || text.length > max) return null;
	if (/[!·●]/.test(text)) return null;
	if (inventedNumber(text, facts) !== undefined) return null;
	const lower = text.toLowerCase();
	if (BANNED_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(lower)))
		return null;
	return text;
}

/** The model's words for one card, or null when any of them breaks a rule. */
export function guardCard(
	card: z.infer<typeof modelSchema>["cards"][number],
	fact: InsightFact,
): Words | null {
	const title = clean(card.title, 100, fact.words);
	const detail = clean(card.detail, 180, fact.words);
	const label = clean(card.label, 28, fact.words);
	if (!title || !detail || !label) return null;
	if (fact.action.type !== "ask") return { title, detail, label };
	const question = clean(card.question, 120, fact.words);
	return question ? { title, detail, label, question } : null;
}

function cardOf(fact: InsightFact, words: Words): DayInsight {
	const action: Action =
		fact.action.type === "ask"
			? {
					...fact.action,
					label: words.label,
					question: words.question ?? fact.action.question,
				}
			: { ...fact.action, label: words.label };
	return {
		id: fact.id,
		figure: fact.figure,
		unit: fact.unit,
		title: words.title,
		detail: words.detail,
		goal: fact.goal,
		action,
		dates: fact.dates,
	};
}

export type InsightsDeps = {
	loadRaw: (userId: string, today: string) => Promise<RawWindow>;
	patterns: (userId: string) => Promise<Pattern[]>;
	added: (userId: string, today: string) => Promise<Added>;
	privacy: (userId: string) => Promise<PrivacySettings>;
	names: (userId: string) => Promise<string[]>;
	compare: (raw: RawWindow, now: Date) => DayComparison[];
	writings: WritingStore;
	seam: SeamDeps;
	now: () => Date;
};

const defaults: InsightsDeps = {
	loadRaw: (userId, today) => loadRawWindow(userId, today, today),
	patterns: async (userId) => (await patternService.list(userId)).patterns,
	added: (userId, today) => loadAdded(userId, today),
	privacy: privacySettings,
	names: peopleNames,
	compare: compareDays,
	writings: dbWritings,
	seam: {},
	now: () => new Date(),
};

/** The model input: only the facts allowed out, by card id. */
export function modelInput(facts: InsightFact[]) {
	return {
		cards: facts
			.filter((f) => f.words)
			.map((f) => ({ id: f.id, action: f.action.type, facts: f.words })),
	};
}

export async function dayInsights(
	userId: string,
	overrides: Partial<InsightsDeps> = {},
): Promise<DayInsightsResponse> {
	const deps = { ...defaults, ...overrides };
	const now = deps.now();
	const today = todayIn(now);
	const [raw, patterns, added, privacy, names] = await Promise.all([
		deps.loadRaw(userId, today),
		deps.patterns(userId).catch(() => {
			console.warn("[days] patterns not read");
			return [] as Pattern[];
		}),
		deps.added(userId, today).catch(() => {
			console.warn("[days] added items not read");
			return { events: [], purchases: [], told: [] } as Added;
		}),
		deps.privacy(userId),
		// Without the names nothing user-written may go out: titles stay out.
		deps.names(userId).catch(() => null),
	]);
	const facts = insightFacts({
		today,
		raw,
		comparisons: deps.compare(raw, now),
		patterns,
		goals: raw.goals,
		added,
		privacy:
			names === null
				? { ...privacy, aiUsesCalendar: false, aiUsesPurchaseDetails: false }
				: privacy,
		names: names ?? [],
	});
	const input = modelInput(facts);
	const written = input.cards.length
		? await writtenFor(deps.writings, userId, "insights", input, async () => {
				const out = await askOrNull(
					{
						task: TASK,
						input,
						schema: modelSchema,
						budgetMs: INSIGHTS_TIMEOUT_MS,
						temperature: 0.3,
					},
					deps.seam,
				);
				if (!out) return null;
				const kept: Record<string, Words> = {};
				for (const card of out.cards) {
					const fact = facts.find((f) => f.id === card.id && f.words);
					const words = fact ? guardCard(card, fact) : null;
					if (fact && words) kept[fact.id] = words;
				}
				return Object.keys(kept).length ? kept : null;
			})
		: null;
	return {
		insights: facts.map((f) => cardOf(f, written?.[f.id] ?? f.rule)),
	};
}
