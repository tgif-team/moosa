/**
 * Convenience food that the day explains (#145). Two detectors, both pure:
 *
 * - Training days: fast food or delivery on days the user trained. A training
 *   day is a workout row, which only the user makes ("Trained today" or a
 *   recorded workout); nothing is guessed from the time of day or from food.
 *   Going to the gym is never the problem, so the words give credit first.
 * - Hard days: fast food or delivery on the same kind of hard day again and
 *   again ("long Thursdays", "deadline days"). What a hard day is comes in as a
 *   `HardDayClassifier`; the default (`defaultHardDays`) is the score's own
 *   idea of a hard day: the day load against the user's own usual days
 *   (`hardDayKinds` in score/hard-day.ts), never a fixed number of hours.
 *   Once it keeps happening it is a habit, not an excuse:
 *   `isRecurringHardDayHabit` tells the score so.
 *
 * Both use the Patterns rules where they apply: at least MIN_MATCHED days and
 * MIN_SHARE of the cases (`enoughEvidence`), and more common on those days than
 * on the others (CARE_MIN_LIFT), so an everyday habit is not pinned on the day.
 * Each pattern carries a better option for next time: a place from the
 * hand-made list when one fits (`pickAlternatives`), else a general idea.
 */

import {
	categoryWords,
	type PatternCare,
	type PatternOption,
	type PatternSituation,
} from "@moosa/shared";
import {
	type Alternative,
	PLACES,
	type Place,
	pickAlternatives,
} from "../moosa/alternatives";
import type { RawWindow } from "../review/load";
import { SCORE_TIME_ZONE } from "../score/constants";
import { dayLoad } from "../score/day-load";
import { type HardDayKind, hardDayKinds } from "../score/hard-day";
import { median, toMoney } from "../score/util";
import {
	chanceOfAtLeast,
	type History,
	historyOf,
	toTransaction,
	typicalTime,
	type WindowPurchase,
} from "./rows";
import {
	daysOnRecord,
	enoughEvidence,
	localDay,
	shiftDay,
	weekdayOf,
	weekdayPlural,
} from "./similar";
import type { DetectedPattern } from "./types";

/** The convenience food these patterns are about. */
export const CONVENIENCE = ["fast_food", "delivery"] as const;
/** The share on these days must be at least this times the share elsewhere. */
export const CARE_MIN_LIFT = 1.5;
/**
 * Highest accepted chance of this many matches if the day made no difference.
 * Looser than the situational detector's MAX_CHANCE: far fewer situations are
 * tried here, and "3 of 4 training days" must survive a burger now and then.
 */
export const CARE_MAX_CHANCE = 0.03;
/** At most this many hard-day patterns; one training-day pattern. */
export const MAX_HARD_DAY_PATTERNS = 2;

export const TRAINING_QUESTION = "Want a plan for after training?";
export const HARD_DAY_QUESTION = "Want a plan for those days?";

export type { HardDayKind };

/** Which of `days` were hard, and how. Days left out were ordinary. */
export type HardDayClassifier = (input: {
	raw: RawWindow;
	/** Local days, newest first. */
	days: string[];
}) => Map<string, Set<HardDayKind>>;

/**
 * The score's day load (`score/day-load.ts`) per day, read the way the
 * hard-day purchases read it (`hardDayKinds`): hard only against the user's
 * own usual days. A long day that comes every week is a usual day for them,
 * so it is not "long" here either.
 */
export const defaultHardDays: HardDayClassifier = ({ raw, days }) => {
	const out = new Map<string, Set<HardDayKind>>();
	if (!raw.events.length) return out;
	for (const day of days) {
		const kinds = hardDayKinds(
			dayLoad({ date: day, events: raw.events, timeZone: SCORE_TIME_ZONE }),
		);
		if (kinds.size) out.set(day, kinds);
	}
	return out;
};

export type CareOptions = {
	hardDays?: HardDayClassifier;
	/** The hand-made places list; tests pass their own. */
	places?: Place[];
};

type Weekday = NonNullable<PatternSituation["weekday"]>;
/** Indexed like `weekdayOf`: 0 = Sunday. */
const WEEKDAYS: Weekday[] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** Most specific first: breaks ties between hard-day groups. */
const HARD_SPECIFICITY: PatternSituation["kind"][] = [
	"long_weekday",
	"deadline",
	"long_day",
];

/**
 * One case: the days that count as one occasion. Usually a single day; a
 * deadline and its eve are one case (D1), so a deadline is counted once and
 * a purchase on either day makes it a hit. `id` is the case's own day (the
 * deadline day), used for ordering.
 */
type Case = { id: string; days: string[] };

type Group = {
	situation: PatternSituation;
	/** Newest first. */
	cases: Case[];
};

const single = (days: string[]): Case[] =>
	days.map((d) => ({ id: d, days: [d] }));

/**
 * Deadline days as cases (D1): a deadline and its eve are one case. A day
 * that is itself due belongs to its own deadline; an eve joins the next
 * day's deadline; a deadline day the calendar does not show (a caller's own
 * classifier) is a case of its own. Newest first.
 */
export function deadlineCases(days: string[], raw: RawWindow): Case[] {
	const due = new Set(
		raw.events
			.filter((e) => e.kind === "deadline")
			.map((e) => localDay(e.startsAt)),
	);
	const byId = new Map<string, string[]>();
	for (const d of [...days].sort()) {
		const next = shiftDay(d, 1);
		const id = !due.has(d) && due.has(next) ? next : d;
		byId.set(id, [...(byId.get(id) ?? []), d]);
	}
	return [...byId]
		.sort((a, b) => b[0].localeCompare(a[0]))
		.map(([id, ds]) => ({ id, days: ds }));
}

const situation = (
	kind: PatternSituation["kind"],
	label: string,
	weekday: Weekday | null = null,
): PatternSituation => ({ kind, weekday, timeOfDay: null, label });

/** The same key the situational detector gives: verdicts carry over. */
const keyOf = (s: PatternSituation, category: string) =>
	[s.kind, s.weekday, s.timeOfDay, category].filter(Boolean).join(":");

const onCampus = (row: WindowPurchase["row"]) =>
	row.locationType === "campus" ||
	/corvinus/i.test(`${row.merchantName ?? ""} ${row.merchantRaw}`);

const names = (purchases: WindowPurchase[]) =>
	purchases.flatMap(({ row }) =>
		row.merchantName ? [row.merchantName, row.merchantRaw] : [row.merchantRaw],
	);

const SHORT_MONTHS = [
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

/** "2026-12-05" as "5 Dec 2026". */
const spokenDate = (iso: string) => {
	const [year, month, day] = iso.split("-").map(Number);
	return `${day} ${SHORT_MONTHS[(month ?? 1) - 1]} ${year}`;
};

export const IDEA_NOTE = "A general idea, not a specific place.";

const IDEAS: Record<PatternCare["kind"], string> = {
	training_day: "You could pack something to eat for after training.",
	hard_day:
		"You could pack something for those days, or keep an easy meal ready at home.",
};

function placeOption(alternative: Alternative, places: Place[]): PatternOption {
	const place = places.find((p) => p.id === alternative.placeId);
	const checked = place ? `, checked ${spokenDate(place.checkedOn)}` : "";
	return {
		line: alternative.line,
		source: "places_list",
		sourceNote: `From Moosa's hand-made list of places near campus${checked}. Not live data, so prices and hours may have changed.`,
	};
}

/**
 * A listed place only where the list can honestly say "near campus": the user
 * shows up on campus, and the purchases were not at home or the gym. For
 * training days the purchases themselves must be on campus, since the gym
 * may be anywhere. Otherwise a general idea.
 */
function betterOption(
	kind: PatternCare["kind"],
	category: string,
	hits: WindowPurchase[],
	usualCost: DetectedPattern["usualCost"],
	history: History,
	raw: RawWindow,
	places: Place[],
): PatternOption {
	const idea: PatternOption = {
		line: IDEAS[kind],
		source: "idea",
		sourceNote: IDEA_NOTE,
	};
	const timed = hits.filter((p) => p.minutes !== null);
	const latest = timed.at(-1);
	if (!latest) return idea;
	const types = hits.map((p) => p.row.locationType);
	const placeType =
		[...new Set(types)].sort(
			(a, b) =>
				types.filter((t) => t === b).length -
					types.filter((t) => t === a).length ||
				String(a).localeCompare(String(b)),
		)[0] ?? null;
	const campusUser = history.purchases.some((p) => onCampus(p.row));
	if (kind === "training_day" ? placeType !== "campus" : !campusUser)
		return idea;
	const [first] = pickAlternatives({
		// A time the user really bought it: the hours must fit that moment.
		at: latest.row.occurredAt,
		usualCategory: category,
		usualCost,
		placeType,
		goals: raw.goals,
		// Not the place they already go to.
		recentMerchants: names(hits),
		knownMerchants: names(history.purchases),
		places,
	});
	return first ? placeOption(first, places) : idea;
}

type Found = { pattern: DetectedPattern; share: number; rank: number };

/** One category on one group of days, or null when it is not a pattern. */
function measure(
	group: Group,
	category: string,
	kind: PatternCare["kind"],
	history: History,
	raw: RawWindow,
	onRecord: Set<string>,
	places: Place[],
	rank: number,
): Found | null {
	const all = history.purchases.filter((p) => p.row.category === category);
	// One currency per pattern: amounts are never added across currencies.
	const used = new Map<string, number>();
	for (const p of all)
		used.set(p.row.currency, (used.get(p.row.currency) ?? 0) + 1);
	const currency = [...used].sort(
		(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
	)[0]?.[0];
	if (!currency) return null;
	const own = all.filter((p) => p.row.currency === currency);

	const caseDays = new Set(group.cases.flatMap((c) => c.days));
	const hits = own.filter((p) => caseDays.has(p.date));
	const hitDays = new Set(hits.map((p) => p.date));
	const matchedCases = group.cases.filter((c) =>
		c.days.some((d) => hitDays.has(d)),
	);
	const matched = matchedCases.length;
	const of = group.cases.length;
	if (!enoughEvidence(matched, of)) return null;
	const share = matched / of;

	// More common on these days than on the other days on record. A case of
	// two days (a deadline and its eve) has two chances, so the bar is the
	// chance of a purchase on any of its days.
	const boughtOn = new Set(own.map((p) => p.date));
	const rest = history.days.filter((d) => !caseDays.has(d) && onRecord.has(d));
	if (rest.length) {
		const perDay = rest.filter((d) => boughtOn.has(d)).length / rest.length;
		const base =
			group.cases.reduce(
				(sum, c) => sum + 1 - (1 - perDay) ** c.days.length,
				0,
			) / of;
		if (share < CARE_MIN_LIFT * base) return null;
		if (chanceOfAtLeast(matched, of, base) > CARE_MAX_CHANCE) return null;
	}

	// One evidence entry per case, dated by its first purchase (the row opens it).
	const evidence = matchedCases.map((c) => {
		const inCase = hits.filter((p) => c.days.includes(p.date));
		return {
			date: inCase[0]?.date ?? c.id,
			transactions: inCase.map((p) => toTransaction(p.row)),
		};
	});
	// Every case, oldest first (#204): a hit dated as its evidence day, so the
	// two agree, a miss by the case's own day.
	const evidenceDate = new Map(
		matchedCases.map((c, i) => [c.id, evidence[i]?.date ?? c.id]),
	);
	const occasions = group.cases
		.map((c) => ({
			date: evidenceDate.get(c.id) ?? c.id,
			happened: evidenceDate.has(c.id),
		}))
		.sort((a, b) => a.date.localeCompare(b.date));
	const perDay = evidence.map((e) =>
		e.transactions.reduce((sum, t) => sum + Number(t.money.amount), 0),
	);
	const total = perDay.reduce((a, b) => a + b, 0);
	const usualCost = toMoney(median(perDay) ?? 0, currency);
	return {
		share,
		rank,
		pattern: {
			key: keyOf(group.situation, category),
			situation: group.situation,
			category,
			matched,
			of,
			typicalTime: typicalTime(hits),
			evidence,
			occasions,
			usualCost,
			weeklyCost: toMoney(total / (history.days.length / 7), currency),
			coveredDays: history.days.length,
			care: {
				kind,
				question:
					kind === "training_day" ? TRAINING_QUESTION : HARD_DAY_QUESTION,
				option: betterOption(
					kind,
					category,
					hits,
					usualCost,
					history,
					raw,
					places,
				),
			},
		},
	};
}

/** Share, then days matched, then the more specific group, then the key. */
const stronger = (a: Found, b: Found) =>
	b.share - a.share ||
	b.pattern.matched - a.pattern.matched ||
	a.rank - b.rank ||
	a.pattern.key.localeCompare(b.pattern.key);

/** Fast food or delivery on training days: at most one pattern. */
export function detectTrainingDayPattern(
	raw: RawWindow,
	now: Date,
	options: CareOptions = {},
): DetectedPattern | null {
	const history = historyOf(raw, now);
	const trained = new Set(raw.workouts.map((w) => localDay(w.startedAt)));
	const cases = history.days.filter((d) => trained.has(d));
	if (!cases.length) return null;
	const onRecord = new Set([
		...daysOnRecord(raw.transactions, raw.events),
		...trained,
	]);
	const group = {
		situation: situation("gym_day", "training days"),
		cases: single(cases),
	};
	const found = CONVENIENCE.flatMap(
		(category) =>
			measure(
				group,
				category,
				"training_day",
				history,
				raw,
				onRecord,
				options.places ?? PLACES,
				0,
			) ?? [],
	).sort(stronger);
	return found[0]?.pattern ?? null;
}

/** The groups of hard days a habit can live on, most specific first. */
function hardDayGroups(
	classes: Map<string, Set<HardDayKind>>,
	days: string[],
	onRecord: Set<string>,
	raw: RawWindow,
): Group[] {
	const has = (d: string, kind: HardDayKind) =>
		onRecord.has(d) && !!classes.get(d)?.has(kind);
	const groups: Group[] = [];
	for (let wd = 0; wd < 7; wd++) {
		groups.push({
			situation: situation(
				"long_weekday",
				`long ${weekdayPlural(wd)}`,
				WEEKDAYS[wd],
			),
			cases: single(days.filter((d) => weekdayOf(d) === wd && has(d, "long"))),
		});
	}
	groups.push({
		situation: situation("deadline", "deadline days"),
		cases: deadlineCases(
			days.filter((d) => has(d, "deadline")),
			raw,
		),
	});
	groups.push({
		situation: situation("long_day", "long days"),
		cases: single(days.filter((d) => has(d, "long"))),
	});
	return groups;
}

/**
 * Fast food or delivery that keeps coming on the same kind of hard day: at
 * most one pattern per category, MAX_HARD_DAY_PATTERNS in all.
 */
export function detectHardDayPatterns(
	raw: RawWindow,
	now: Date,
	options: CareOptions = {},
): DetectedPattern[] {
	const history = historyOf(raw, now);
	const classes = (options.hardDays ?? defaultHardDays)({
		raw,
		days: history.days,
	});
	const onRecord = daysOnRecord(raw.transactions, raw.events);
	const groups = hardDayGroups(classes, history.days, onRecord, raw);
	const best: Found[] = [];
	for (const category of CONVENIENCE) {
		const found = groups
			.flatMap(
				(group) =>
					measure(
						group,
						category,
						"hard_day",
						history,
						raw,
						onRecord,
						options.places ?? PLACES,
						HARD_SPECIFICITY.indexOf(group.situation.kind),
					) ?? [],
			)
			.sort(stronger);
		if (found[0]) best.push(found[0]);
	}
	return best
		.sort(stronger)
		.slice(0, MAX_HARD_DAY_PATTERNS)
		.map((f) => f.pattern);
}

/** Both detectors; a key found by both keeps the hard-day reading. */
export function detectCare(
	raw: RawWindow,
	now: Date,
	options: CareOptions = {},
): DetectedPattern[] {
	const hard = detectHardDayPatterns(raw, now, options);
	const training = detectTrainingDayPattern(raw, now, options);
	return training && !hard.some((p) => p.key === training.key)
		? [training, ...hard]
		: hard;
}

/**
 * The situational patterns with the care ones merged in: a care pattern takes
 * the place of the situational one with its key (same days, kinder words, a
 * better option), the rest come after. Over `max`, situational ones go first.
 */
export function withCare(
	situational: DetectedPattern[],
	care: DetectedPattern[],
	max: number,
): DetectedPattern[] {
	const byKey = new Map(care.map((p) => [p.key, p]));
	const merged = [
		...situational.map((p) => byKey.get(p.key) ?? p),
		...care.filter((p) => !situational.some((s) => s.key === p.key)),
	];
	let extra = merged.length - max;
	for (let i = merged.length - 1; i >= 0 && extra > 0; i--) {
		if (merged[i]?.care) continue;
		merged.splice(i, 1);
		extra--;
	}
	return merged;
}

const TRAINING_VERBS: Record<string, string> = {
	fast_food: "grabbed fast food",
	delivery: "ordered food delivery",
};

/** A place name keeps its capital; a general idea reads on mid-sentence. */
const nextTime = (option: PatternOption) =>
	`For next time, ${
		option.source === "idea"
			? option.line.charAt(0).toLowerCase() + option.line.slice(1)
			: option.line
	}`;

/**
 * The words under a care pattern, from its numbers; null for the others.
 * Credit first, never blame, said once: "You trained on 4 days in the last 6
 * weeks and grabbed fast food on 3 of them. Going counts. For next time, ..."
 */
export function careSentence(
	p: Pick<
		DetectedPattern,
		"care" | "category" | "matched" | "of" | "situation" | "coveredDays"
	>,
): string | null {
	if (!p.care) return null;
	const food = categoryWords(p.category);
	if (p.care.kind === "training_day") {
		const weeks = Math.max(1, Math.round(p.coveredDays / 7));
		const verb = TRAINING_VERBS[p.category] ?? `bought ${food}`;
		const howMany =
			p.matched === p.of ? `all ${p.matched}` : `${p.matched} of them`;
		return `You trained on ${p.of} days in the last ${weeks} weeks and ${verb} on ${howMany}. Going counts. ${nextTime(p.care.option)}`;
	}
	// A deadline and its eve are one case (D1), so the count is of deadlines.
	const what =
		p.situation.kind === "deadline" ? "deadlines" : p.situation.label;
	const count =
		p.matched === p.of
			? `Your last ${p.of} ${what} all ended in ${food}.`
			: `Most of your ${what} end in ${food}: ${p.matched} of the last ${p.of}.`;
	return `${count} ${nextTime(p.care.option)}`;
}

export type HardDayHabit = Pick<
	DetectedPattern,
	"category" | "situation" | "care"
>;

/**
 * For the score (#145, point 5): true when a purchase on a hard day belongs to
 * a hard-day habit the user already has, so the day must not excuse it again.
 * `habits` are the user's hard-day patterns (`hardDayHabits` in store.ts, or
 * `detectHardDayPatterns`); others are ignored. `day` is how the purchase's
 * day is classified, empty when it was an ordinary day. Pure.
 */
export function isRecurringHardDayHabit(input: {
	category: string | null;
	/** The purchase's local day, "YYYY-MM-DD" (Europe/Budapest). */
	date: string;
	day: Iterable<HardDayKind>;
	habits: readonly HardDayHabit[];
}): boolean {
	const { category, date, habits } = input;
	if (!category) return false;
	const day = new Set(input.day);
	return habits.some(({ care, situation: s, category: c }) => {
		if (care?.kind !== "hard_day" || c !== category) return false;
		if (s.kind === "deadline") return day.has("deadline");
		if (s.kind === "long_day") return day.has("long");
		if (s.kind === "long_weekday")
			return day.has("long") && s.weekday === WEEKDAYS[weekdayOf(date)];
		return false;
	});
}
