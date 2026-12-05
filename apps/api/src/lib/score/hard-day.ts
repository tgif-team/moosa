import type { PurchaseContextKind } from "@moosa/shared";
import {
	DAY_LOAD_WEIGHTS,
	GET_THROUGH_BIG_FACTOR,
	GET_THROUGH_CATEGORIES,
	GET_THROUGH_FALLBACK_CAP,
	GET_THROUGH_FALLBACK_CAP_OTHER,
	GET_THROUGH_FALLBACK_DAY_SHARE,
	GET_THROUGH_MIN_SAMPLES,
	HARD_DAY_ASK_AT,
	HARD_DAY_EXCUSE_AT,
	HARD_DAY_MAX_EXAMPLES,
	HARD_DAY_MIN_CONFIDENCE,
	HARD_DAY_MIN_HEAVINESS,
	HARD_DAY_PRIOR_WEIGHT,
	HARD_DAY_SIMILAR_HEAVINESS,
} from "./constants";
import type { DayLoad } from "./day-load";
import type { HardDayMark } from "./types";
import { clamp, median } from "./util";

/**
 * Hard-day purchases (#145, docs/SCORE.md "Hard-day purchases"): the pure
 * rules around the decision model's question "was this purchase about
 * getting through a demanding day?". Which purchases qualify, when a day is
 * worth asking about, the rule estimate used without the model, the bands,
 * the reason line, and which kind of hard day it was (for the care
 * patterns' habit check). No I/O.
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

/** "long": a heavier schedule than usual for this user. "deadline": a deadline due that day or the next. */
export type HardDayKind = "long" | "deadline";

/**
 * The one idea of a hard day, shared by the score and the care patterns
 * (`patterns/care.ts`): a day is hard only when `hardEnough` says so (against
 * the user's own usual days, never a fixed line). Then it is "long" when the
 * schedule alone (booked hours, late end, early start, without the deadline
 * part) reaches HARD_DAY_MIN_HEAVINESS, and "deadline" when the day load
 * has a deadline soon. Usual and unknown days: empty. Pure.
 */
export function hardDayKinds(load: DayLoad | null): Set<HardDayKind> {
	const kinds = new Set<HardDayKind>();
	if (!hardEnough(load) || !load.compared) return kinds;
	const w = DAY_LOAD_WEIGHTS;
	const { z } = load.compared;
	const schedule =
		1 -
		Math.exp(
			-(
				w.bookedHours * z.bookedHours +
				w.lateEnd * z.lateEnd +
				w.earlyStart * z.earlyStart
			),
		);
	if (Math.round(schedule * 100) / 100 >= HARD_DAY_MIN_HEAVINESS)
		kinds.add("long");
	if (load.day.deadlineSoon) kinds.add("deadline");
	return kinds;
}

/**
 * The marks for one reviewed day's purchases (ScoreInput.hardDay), from
 * stored probabilities. A purchase that belongs to a hard-day habit the user
 * already has (`isHabit`, the care patterns' `isRecurringHardDayHabit`) is
 * not excused again: it keeps its normal treatment.
 */
export function hardDayMarks(opts: {
	/** The reviewed day's purchases. */
	purchases: { id: string; category: string | null }[];
	/** transactionId → stored probability. */
	decisions: ReadonlyMap<string, number>;
	/** The reviewed day's load (only read when something is excused). */
	load: () => DayLoad | null;
	/** Whether a purchase of this category on this day is a hard-day habit. */
	isHabit?: (category: string | null) => boolean;
}): Record<string, HardDayMark> {
	const out: Record<string, HardDayMark> = {};
	let reason: string | null = null;
	for (const x of opts.purchases) {
		const p = opts.decisions.get(x.id);
		if (p === undefined) continue;
		const band = bandOf(p);
		if (band === "none") continue;
		if (opts.isHabit?.(x.category)) continue;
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
