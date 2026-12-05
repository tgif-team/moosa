import type { PurchaseContextKind } from "@moosa/shared";
import {
	GET_THROUGH_BIG_FACTOR,
	GET_THROUGH_CATEGORIES,
	GET_THROUGH_FALLBACK_CAP,
	GET_THROUGH_FALLBACK_CAP_OTHER,
	GET_THROUGH_FALLBACK_DAY_SHARE,
	GET_THROUGH_MIN_SAMPLES,
	HARD_DAY_ASK_AT,
	HARD_DAY_EXCUSE_AT,
	HARD_DAY_HABIT_DAYS,
	HARD_DAY_HABIT_TIMES,
	HARD_DAY_MAX_EXAMPLES,
	HARD_DAY_MIN_CONFIDENCE,
	HARD_DAY_MIN_HEAVINESS,
	HARD_DAY_PRIOR_WEIGHT,
	HARD_DAY_SIMILAR_HEAVINESS,
} from "./constants";
import type { DayLoad } from "./day-load";
import type { HardDayMark } from "./types";
import { addDays, clamp, median, weekdayIndex } from "./util";

/**
 * Hard-day purchases (#145, docs/SCORE.md "Hard-day purchases"): the pure
 * rules around the decision model's question "was this purchase about
 * getting through a demanding day?". Which purchases qualify, when a day is
 * worth asking about, the rule estimate used without the model, the bands,
 * the reason line and the "habit, not a hard day" check. No I/O.
 */

export type GetThrough =
	| { ok: true; kind: string; usual: number | null; ratio: number | null }
	| { ok: false; why: "category" | "big" };

/**
 * Whether a purchase can be explained by a hard day: a get-through
 * category (quick food, coffee and snacks, delivery, a taxi or ride) and
 * not a big spend for this user. Big is more than GET_THROUGH_BIG_FACTOR ×
 * the median of their earlier purchases in the category (with at least
 * GET_THROUGH_MIN_SAMPLES of them); with fewer, the larger of a fixed cap
 * and half their usual day.
 */
export function getThrough(opts: {
	amount: number;
	/** Category key (`categoryKey`). */
	category: string | null;
	currency: string;
	/** Amounts of the user's earlier purchases in the same category (last 90 days). */
	history: number[];
	/** The user's usual flexible spend for the day (`baselineFor`), if known. */
	usualDay?: number | null;
}): GetThrough {
	const kind = opts.category
		? GET_THROUGH_CATEGORIES[opts.category]
		: undefined;
	if (!kind) return { ok: false, why: "category" };
	const usual =
		opts.history.length >= GET_THROUGH_MIN_SAMPLES
			? median(opts.history)
			: null;
	const cap =
		usual !== null && usual > 0
			? usual * GET_THROUGH_BIG_FACTOR
			: Math.max(
					GET_THROUGH_FALLBACK_CAP[opts.currency] ??
						GET_THROUGH_FALLBACK_CAP_OTHER,
					(opts.usualDay ?? 0) * GET_THROUGH_FALLBACK_DAY_SHARE,
				);
	if (opts.amount > cap) return { ok: false, why: "big" };
	return {
		ok: true,
		kind,
		usual,
		ratio:
			usual !== null && usual > 0
				? Math.round((opts.amount / usual) * 10) / 10
				: null,
	};
}

/** Whether a day's load says enough to ask about it at all (usual or unknown days: no). */
export function hardEnough(load: DayLoad | null): load is DayLoad & {
	heaviness: number;
} {
	return (
		load !== null &&
		load.heaviness !== null &&
		load.heaviness >= HARD_DAY_MIN_HEAVINESS &&
		load.confidence >= HARD_DAY_MIN_CONFIDENCE
	);
}

/** The words of an answer, as the user tapped it. */
export const ANSWER_WORDS: Record<PurchaseContextKind, string> = {
	rough_day: "Rough day",
	needed: "Needed",
	impulse: "Just wanted it",
	treat: "A treat",
	planned: "Planned",
};

/** Answers that say the purchase was not a free choice. */
const NOT_FREE: readonly PurchaseContextKind[] = ["rough_day", "needed"];

/** One of the user's own earlier answers, with the situation it was given in. */
export type PastAnswer = {
	transactionId: string;
	/** Local day of the purchase. */
	date: string;
	category: string | null;
	timeOfDay: string | null;
	/** That day's heaviness. */
	heaviness: number;
	kind: PurchaseContextKind;
};

/**
 * The user's answers in situations like this one: same category, a day
 * whose heaviness is within HARD_DAY_SIMILAR_HEAVINESS, before the
 * purchase's day; newest first, at most HARD_DAY_MAX_EXAMPLES.
 */
export function similarAnswers(
	past: PastAnswer[],
	now: {
		transactionId: string;
		date: string;
		category: string | null;
		heaviness: number;
	},
): PastAnswer[] {
	return past
		.filter(
			(a) =>
				a.transactionId !== now.transactionId &&
				a.date <= now.date &&
				a.category === now.category &&
				Math.abs(a.heaviness - now.heaviness) <= HARD_DAY_SIMILAR_HEAVINESS,
		)
		.sort(
			(a, b) =>
				b.date.localeCompare(a.date) ||
				a.transactionId.localeCompare(b.transactionId),
		)
		.slice(0, HARD_DAY_MAX_EXAMPLES);
}

/**
 * The rule estimate (used without the model): the day's heaviness as a
 * prior worth HARD_DAY_PRIOR_WEIGHT answers, pulled toward what the user
 * said in similar situations ("Rough day" and "Needed" count for, the
 * other answers against). No fixed hours anywhere.
 */
export function ruleEstimate(heaviness: number, similar: PastAnswer[]): number {
	const forIt = similar.filter((a) => NOT_FREE.includes(a.kind)).length;
	const p =
		(HARD_DAY_PRIOR_WEIGHT * heaviness + forIt) /
		(HARD_DAY_PRIOR_WEIGHT + similar.length);
	return Math.round(clamp(p, 0, 1) * 100) / 100;
}

export type HardDayBand = "excuse" | "ask" | "none";

export function bandOf(p: number): HardDayBand {
	if (p >= HARD_DAY_EXCUSE_AT) return "excuse";
	if (p >= HARD_DAY_ASK_AT) return "ask";
	return "none";
}

const HEAVY_FACT =
	/later than you usually finish|more than on|earlier than usual|deadline/i;

/** The reason line's words for a demanding day: its heavier-than-usual facts (at most two). */
export function dayReason(load: DayLoad): string {
	const heavy = load.facts.filter((f) => HEAVY_FACT.test(f)).slice(0, 2);
	return (heavy.length ? heavy : load.facts.slice(0, 1)).join("; ");
}

/** A purchase that was excused, by the user ("Rough day") or by Moosa. */
export type Excused = {
	transactionId: string;
	date: string;
	category: string | null;
};

/**
 * A habit, not a hard day: the same weekday and category were excused
 * HARD_DAY_HABIT_TIMES or more times in the HARD_DAY_HABIT_DAYS before.
 *
 * TODO(#145 merge): swap for the pattern lane's `isRecurringHardDayHabit`
 * from `lib/patterns` once it lands; this local rule has the same meaning.
 */
export function isRecurringHardDayHabitLocal(
	excused: Excused[],
	now: { date: string; category: string | null },
): boolean {
	if (now.category === null) return false;
	const from = addDays(now.date, -HARD_DAY_HABIT_DAYS);
	const weekday = weekdayIndex(now.date);
	const days = new Set(
		excused
			.filter(
				(e) =>
					e.category === now.category &&
					e.date >= from &&
					e.date < now.date &&
					weekdayIndex(e.date) === weekday,
			)
			.map((e) => e.date),
	);
	return days.size >= HARD_DAY_HABIT_TIMES;
}

/**
 * The marks for one reviewed day's purchases (ScoreInput.hardDay), from
 * stored probabilities. A purchase the user answered "Rough day", or one
 * Moosa is fairly sure about, counts as excused for the habit check.
 */
export function hardDayMarks(opts: {
	date: string;
	/** The reviewed day's purchases. */
	purchases: { id: string; category: string | null }[];
	/** Every purchase of the window, for the habit check. */
	history: { id: string; date: string; category: string | null }[];
	/** transactionId → stored probability. */
	decisions: ReadonlyMap<string, number>;
	/** transactionId → the user's kind (any purchase of the window). */
	userKinds: ReadonlyMap<string, PurchaseContextKind | null>;
	/** The reviewed day's load (only read when something is excused). */
	load: () => DayLoad | null;
}): Record<string, HardDayMark> {
	const out: Record<string, HardDayMark> = {};
	let excused: Excused[] | null = null;
	let reason: string | null = null;
	for (const x of opts.purchases) {
		const p = opts.decisions.get(x.id);
		if (p === undefined) continue;
		const band = bandOf(p);
		if (band === "none") continue;
		excused ??= opts.history
			.filter((h) => {
				const kind = opts.userKinds.get(h.id);
				if (kind) return kind === "rough_day";
				const q = opts.decisions.get(h.id);
				return q !== undefined && q >= HARD_DAY_EXCUSE_AT;
			})
			.map((h) => ({
				transactionId: h.id,
				date: h.date,
				category: h.category,
			}));
		if (
			isRecurringHardDayHabitLocal(excused, {
				date: opts.date,
				category: x.category,
			})
		)
			continue;
		if (band === "ask") {
			out[x.id] = { band: "ask" };
			continue;
		}
		if (reason === null) {
			const load = opts.load();
			reason = load ? dayReason(load) : "";
		}
		if (!reason) continue;
		out[x.id] = { band: "excuse", reason };
	}
	return out;
}
