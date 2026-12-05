import { db, eq, hardDayDecisions } from "@moosa/db";
import type { PrivacySettings } from "@moosa/shared";
import { categoryWords } from "@moosa/shared";
import { decide, type Question } from "../decide";
import { baselineFor } from "../score/baseline";
import { type DayLoad, dayLoad } from "../score/day-load";
import { categoryKey, prepare } from "../score/days";
import {
	ANSWER_WORDS,
	getThrough,
	hardEnough,
	type PastAnswer,
	ruleEstimate,
	similarAnswers,
} from "../score/hard-day";
import {
	BASELINE_MAX_DAYS,
	penalisedFor,
	SCORE_TIME_ZONE,
} from "../score/index";
import { addDays } from "../score/util";
import { type ReviewWindow, scoreInputFor } from "./load";

/**
 * Hard-day decisions (#145, docs/SCORE.md "Hard-day purchases"): for each
 * penalised get-through purchase of the reviewed days on a day demanding
 * for this user, one yes/no question to the decision model (Clef,
 * `decide()`), or the rule estimate without it. Decided once per purchase
 * and stored; the fast path (`storedDecisions`) only reads.
 */

export const HARD_DAY_QUESTION =
	"Was this purchase most likely about getting through a demanding day, rather than a free choice?";

export type HardDaySource = "model" | "fallback";

export type HardDayDecision = { p: number; source: HardDaySource };

/** transactionId → the stored decision, for the window's purchases. */
export type HardDayDecisions = Map<string, HardDayDecision>;

export type StoredHardDay = HardDayDecision & {
	transactionId: string;
	heaviness: number;
	confidence: number;
};

export type HardDayStore = {
	decisions(userId: string): Promise<StoredHardDay[]>;
	/** Inserts; a purchase already decided keeps its first decision. */
	save(userId: string, rows: StoredHardDay[]): Promise<void>;
};

export const dbHardDayStore: HardDayStore = {
	async decisions(userId) {
		const rows = await db
			.select()
			.from(hardDayDecisions)
			.where(eq(hardDayDecisions.userId, userId));
		return rows.map((r) => ({
			transactionId: r.transactionId,
			p: r.p,
			heaviness: r.heaviness,
			confidence: r.confidence,
			source: r.source,
		}));
	},
	async save(userId, rows) {
		if (rows.length === 0) return;
		await db
			.insert(hardDayDecisions)
			.values(rows.map((r) => ({ ...r, userId })))
			.onConflictDoNothing();
	},
};

export type HardDayDeps = {
	decide?: typeof decide;
	store?: HardDayStore;
};

/** Stored rows → decisions for the window's purchases. */
export function hardDaysOf(
	w: ReviewWindow,
	rows: StoredHardDay[],
): HardDayDecisions {
	const inWindow = new Set(w.transactions.map((x) => x.transaction.id));
	return new Map(
		rows
			.filter((r) => inWindow.has(r.transactionId))
			.map((r) => [r.transactionId, { p: r.p, source: r.source }]),
	);
}

/** Day loads per local day, worked out once each. */
export function dayLoads(w: ReviewWindow): (date: string) => DayLoad | null {
	const memo = new Map<string, DayLoad | null>();
	return (date) => {
		if (!memo.has(date))
			memo.set(
				date,
				dayLoad({ date, events: w.events, timeZone: SCORE_TIME_ZONE }),
			);
		return memo.get(date) ?? null;
	};
}

export type HardDayCandidate = {
	transactionId: string;
	date: string;
	merchant: string;
	category: string;
	/** "quick food", "coffee or a snack", "delivery", "a taxi or ride". */
	kind: string;
	/** Amount ÷ the user's usual for the category; null without a usual. */
	ratio: number | null;
	timeOfDay: string | null;
	/** "HH:MM" local; null when only the date is known. */
	localTime: string | null;
	load: DayLoad & { heaviness: number };
};

const timeFormat = new Intl.DateTimeFormat("en-GB", {
	timeZone: SCORE_TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

/**
 * The purchases of `w.from`…`w.to` to decide: penalised before any answer
 * (off-goal, late-night; not after a Pause), get-through and not big, on a
 * day that is demanding enough for this user (`hardEnough`), not decided
 * yet and not answered with a kind (the user's answer wins anyway).
 */
export function hardDayCandidates(
	w: ReviewWindow,
	decided: ReadonlySet<string>,
	loadOf: (date: string) => DayLoad | null = dayLoads(w),
): HardDayCandidate[] {
	const byId = new Map(w.transactions.map((x) => [x.transaction.id, x]));
	const out: HardDayCandidate[] = [];
	for (let date = w.from; date <= w.to; date = addDays(date, 1)) {
		const input = scoreInputFor(w, date);
		const penalised = penalisedFor(input).filter(
			(c) =>
				!decided.has(c.item.transactionId) &&
				!w.purchaseContext?.get(c.item.transactionId),
		);
		if (penalised.length === 0) continue;
		const load = loadOf(date);
		if (!hardEnough(load)) continue;
		const p = prepare(input);
		const usualDay = baselineFor(p, date)?.usual ?? null;
		const from = addDays(date, -BASELINE_MAX_DAYS);
		for (const c of penalised) {
			const x = byId.get(c.item.transactionId);
			if (!x || c.category === null) continue;
			const history = w.transactions
				.filter(
					(h) =>
						h.transaction.id !== x.transaction.id &&
						h.date >= from &&
						h.transaction.occurredAt < x.transaction.occurredAt &&
						h.transaction.money.currency === p.currency &&
						categoryKey(h.transaction.category) === c.category,
				)
				.map((h) => Number(h.transaction.money.amount));
			const fit = getThrough({
				amount: c.amount,
				category: c.category,
				currency: p.currency,
				history,
				usualDay,
			});
			if (!fit.ok) continue;
			out.push({
				transactionId: c.item.transactionId,
				date,
				merchant: c.item.merchant,
				category: c.category,
				kind: fit.kind,
				ratio: fit.ratio,
				timeOfDay: x.context.timeOfDay,
				localTime:
					x.context.timeOfDay === null
						? null
						: timeFormat.format(new Date(x.transaction.occurredAt)),
				load,
			});
		}
	}
	return out;
}

/** The user's own answers with a kind, each with its day's heaviness (days without one are left out). */
export function pastAnswers(
	w: ReviewWindow,
	loadOf: (date: string) => DayLoad | null = dayLoads(w),
): PastAnswer[] {
	const out: PastAnswer[] = [];
	for (const x of w.transactions) {
		const kind = w.purchaseContext?.get(x.transaction.id);
		if (!kind) continue;
		const heaviness = loadOf(x.date)?.heaviness ?? null;
		if (heaviness === null) continue;
		out.push({
			transactionId: x.transaction.id,
			date: x.date,
			category: categoryKey(x.transaction.category),
			timeOfDay: x.context.timeOfDay,
			heaviness,
			kind,
		});
	}
	return out;
}

/**
 * What the decision model is shown for one purchase. The merchant name
 * only with "Let the AI read your purchase details" on; never event titles
 * (the facts carry none), never notes, never other purchases' merchants.
 */
export function hardDayState(
	c: HardDayCandidate,
	examples: PastAnswer[],
	withMerchant: boolean,
): Record<string, unknown> {
	return {
		task: HARD_DAY_QUESTION,
		day: {
			heaviness: c.load.heaviness,
			confidence: c.load.confidence,
			facts: c.load.facts,
			note: "Heaviness 0–1 is how demanding the day was against this user's own usual days (0 = a usual day). Confidence 0–1 is how much calendar history that comparison rests on.",
		},
		purchase: {
			kind: c.kind,
			category: categoryWords(c.category),
			timeOfDay: c.timeOfDay,
			localTime: c.localTime,
			amountVsUsual:
				c.ratio === null
					? "no usual amount yet"
					: `${c.ratio}× your usual for ${categoryWords(c.category)}`,
			...(withMerchant ? { merchant: c.merchant } : {}),
		},
		pastAnswersInSimilarSituations: examples.map((a) => ({
			category: a.category ? categoryWords(a.category) : null,
			timeOfDay: a.timeOfDay,
			heaviness: a.heaviness,
			answer: ANSWER_WORDS[a.kind],
		})),
	};
}

const QUESTIONS = {
	hardDay: {
		type: "noul",
		instructions: HARD_DAY_QUESTION,
		criteria: {
			true: "The day was demanding for this user and the purchase helped them get through it (quick food, coffee, delivery, a ride home), as their own past answers in similar situations suggest.",
			false:
				"A free choice: the day was not unusually demanding for them, or they usually call purchases like this a want or a treat.",
		},
	},
} satisfies Record<string, Question>;

/**
 * Decides the window's undecided candidates (side by side, one model call
 * each), stores them, and returns every stored decision for the window's
 * purchases. With "Let the AI read your calendar" off the model is not
 * asked (the day's facts come from the calendar): the rule estimate
 * decides, stored as `fallback`.
 */
export async function decideHardDays(
	userId: string,
	w: ReviewWindow,
	settings: PrivacySettings,
	deps: HardDayDeps = {},
): Promise<HardDayDecisions> {
	const store = deps.store ?? dbHardDayStore;
	const ask = deps.decide ?? decide;
	const stored = await store.decisions(userId);
	const loadOf = dayLoads(w);
	const candidates = hardDayCandidates(
		w,
		new Set(stored.map((r) => r.transactionId)),
		loadOf,
	);
	if (candidates.length === 0) return hardDaysOf(w, stored);
	const past = pastAnswers(w, loadOf);
	const rows = await Promise.all(
		candidates.map(async (c): Promise<StoredHardDay> => {
			const examples = similarAnswers(past, {
				transactionId: c.transactionId,
				date: c.date,
				category: c.category,
				heaviness: c.load.heaviness,
			});
			const estimate = ruleEstimate(c.load.heaviness, examples);
			const fallback = { hardDay: { type: "noul" as const, noul: estimate } };
			const base = {
				transactionId: c.transactionId,
				heaviness: c.load.heaviness,
				confidence: c.load.confidence,
			};
			if (!settings.aiUsesCalendar)
				return { ...base, p: estimate, source: "fallback" };
			const answers = await ask({
				state: hardDayState(c, examples, settings.aiUsesPurchaseDetails),
				questions: QUESTIONS,
				fallback,
			});
			// decide() hands back the fallback object itself when it falls back.
			const source: HardDaySource = answers === fallback ? "fallback" : "model";
			return {
				...base,
				p: Math.round(answers.hardDay.noul * 100) / 100,
				source,
			};
		}),
	);
	await store.save(userId, rows);
	// Read back: if another load stored a purchase first, its decision is kept.
	return hardDaysOf(w, await store.decisions(userId));
}
