import { and, db, eq, patterns, purchaseContext } from "@moosa/db";
import type {
	AutoContext,
	ContextSnapshot,
	Goal,
	PurchaseContextKind,
	Transaction,
} from "@moosa/shared";
import { fetchCalendar } from "../calendar/fetch";
import { refreshStaleCalendars } from "../calendar/store";
import {
	loadSaving,
	type SavingWindow,
	savingFor,
} from "../categorise/savings";
import { buildContext } from "../context";
import { dateOnlyIds } from "../date-only";
import { sharesOf, yourPart } from "../money/splits";
import { hiddenKeys, maskPeople, towardGoalIds } from "../money/store";
import { type HardDayHabit, isRecurringHardDayHabit } from "../patterns/care";
import type { PatternStore, StoredData } from "../patterns/store";
import { getUserGoals } from "../pause/goals";
import { type DayReflection, getReflectionsInRange } from "../pause/store";
import { dayLoad } from "../score/day-load";
import { categoryKey } from "../score/days";
import {
	type HardDayKind,
	hardDayKinds,
	hardDayMarks,
} from "../score/hard-day";
import type { ExceptionDay } from "../score/index";
import {
	BASELINE_MAX_DAYS,
	CALIBRATION_WINDOW_DAYS,
	SCORE_TIME_ZONE,
	type ScoreInput,
	type ScoreReflection,
} from "../score/index";
import { addDays, localParts } from "../score/util";
import { privacySettings } from "../settings";
import { loadTripDays, withTripDays } from "../trips/score-days";
import {
	type AiDecideDeps,
	type AiDecisionStore,
	aiDecisions,
	storedDecisions,
} from "./ai-decide";
import {
	type CalendarEventLike,
	detectExceptionDays,
	type ExceptionDayDetector,
	exceptionDaysWith,
} from "./exceptions";
import { type FinePattern, fineKinds } from "./fine";
import { detectFixedCosts } from "./fixed-costs";
import { frozenCategories } from "./freeze";
import { type GoalDecisions, goalMatchesFor } from "./goal-ai";
import type { HardDayStore } from "./hard-day";

/**
 * Builds the score engine's input (`ScoreInput`) for a user and day from
 * the database. Split in three so the mapping is testable without a
 * database:
 *
 * - `loadReviewWindow`: the queries (one per table, for the whole window);
 * - `buildWindow`: pure; spending only, local days, context snapshots;
 * - `scoreInputFor`: pure; the engine input for one reviewed day.
 *
 * The same window serves a single day or a range of days, and gives the
 * same `ScoreInput` for a day either way.
 */

export const REVIEW_TIME_ZONE = SCORE_TIME_ZONE;

/**
 * How far back the engine can look: the calibration window (28 days)
 * looks back a full baseline window (90 days) from each of its days.
 * Older transactions are ignored by the engine anyway.
 */
export const LOOKBACK_DAYS = BASELINE_MAX_DAYS + CALIBRATION_WINDOW_DAYS;

/** Deadlines up to 48 h after a purchase shape its context. */
const EVENTS_AHEAD_DAYS = 3;

type Location = ContextSnapshot["locationType"];

export type RawTransaction = {
	id: string;
	amount: string;
	currency: string;
	merchantRaw: string;
	merchantName: string | null;
	category: string | null;
	occurredAt: Date;
	source: Transaction["source"];
	locationType: Location | null;
	/** From `transaction_flags`: only the date is real. */
	dateOnly?: boolean;
};

export type RawEvent = CalendarEventLike & {
	kind: "class" | "deadline" | "all_day";
};

export type RawWindow = {
	transactions: RawTransaction[];
	events: RawEvent[];
	/** `endedAt` equals `startedAt` on a "Trained today" tap. */
	workouts: { startedAt: Date; endedAt?: Date | null }[];
	goals: Goal[];
	reflections: DayReflection[];
	/** #65: the user's answers; kind null when only a note was kept. */
	purchaseContexts?: StoredContext[];
	/** Purchases whose answer came after their day settled (never in a score). */
	lateContextIds?: string[];
	finePatterns?: FinePattern[];
	saving?: SavingWindow | null;
	/** #269: the user's trips, as planned exception days. */
	tripDays?: ExceptionDay[];
};

export type StoredContext = {
	transactionId: string;
	kind: PurchaseContextKind | null;
};

export type WindowTransaction = {
	transaction: Transaction;
	/** Local day, Europe/Budapest. */
	date: string;
	context: ContextSnapshot;
};

export type ReviewWindow = {
	/** First and last reviewed day. Data starts LOOKBACK_DAYS before `from`. */
	from: string;
	to: string;
	transactions: WindowTransaction[];
	events: RawEvent[];
	goals: Goal[];
	reflections: DayReflection[];
	/** AI goal matches for the goals' current words (#65), with "purchase details" on. */
	goalDecisions?: GoalDecisions;
	/** eventId → the AI's exception kind, null for an ordinary day (#65), with "calendar" on. */
	eventKinds?: Map<string, string | null>;
	/**
	 * #65 purchase context: transactionId → the user's answer (null when only
	 * a note was kept, which answers the question but moves no points).
	 */
	purchaseContext?: Map<string, PurchaseContextKind | null>;
	/** Purchases answered after their day settled: they teach, never score. */
	lateContextIds?: Set<string>;
	fine?: FinePattern[];
	/**
	 * #145: stored hard-day decisions for the window's purchases
	 * (`review/hard-day.ts`): probability and whether the model or the rule
	 * estimate decided.
	 */
	hardDays?: Map<string, { p: number; source: "model" | "fallback" }>;
	/**
	 * #145: the user's hard-day habits (`hardDayHabits` in patterns/store.ts):
	 * a purchase that belongs to one is not excused by the day again.
	 */
	hardDayHabits?: HardDayHabit[];
	saving?: SavingWindow | null;
	/** #269: the user's trips, as planned exception days. */
	tripDays?: ExceptionDay[];
};

export type ReviewSeams = {
	exceptionDays?: ExceptionDayDetector;
};

/** Kinds for the given purchases, keys sorted so the fingerprint is stable (#65). */
function kindsFor(
	w: ReviewWindow,
	ids: string[],
): Record<string, PurchaseContextKind> {
	const out: Record<string, PurchaseContextKind> = {};
	for (const id of [...ids].sort()) {
		const kind = w.purchaseContext?.get(id);
		if (kind) out[id] = kind;
	}
	return out;
}

const localDay = (d: Date) =>
	localParts(d.toISOString(), REVIEW_TIME_ZONE).date;

const HOUR_MS = 3_600_000;

/**
 * Only the events and workouts that can shape a purchase's context: same
 * local day (a day is at most 25 h, so ±26 h covers it) or a deadline up
 * to 48 h ahead. `buildContext` formats a date per event it looks at, so
 * handing it the whole window made a review take ~150 ms; the result is
 * the same.
 */
function nearby(raw: RawWindow, at: number) {
	return {
		events: raw.events.filter(
			(e) =>
				e.startsAt.getTime() >= at - 26 * HOUR_MS &&
				e.startsAt.getTime() <= at + 49 * HOUR_MS,
		),
		workouts: raw.workouts.filter(
			(w) => Math.abs(w.startedAt.getTime() - at) <= 26 * HOUR_MS,
		),
	};
}

/** Pure: keeps spending only (amount > 0) inside the window and adds context snapshots. */
export function buildWindow(
	raw: RawWindow,
	from: string,
	to: string,
): ReviewWindow {
	const start = addDays(from, -LOOKBACK_DAYS);
	const spending = raw.transactions
		.filter((t) => Number(t.amount) > 0)
		.map((t) => ({ row: t, date: localDay(t.occurredAt) }))
		.filter((x) => x.date >= start && x.date <= to)
		.sort(
			(a, b) =>
				a.row.occurredAt.getTime() - b.row.occurredAt.getTime() ||
				a.row.id.localeCompare(b.row.id),
		);
	const rows = spending.map((x) => x.row);
	const transactions = spending.map(({ row, date }) => ({
		transaction: {
			id: row.id,
			money: { amount: row.amount, currency: row.currency },
			merchantRaw: row.merchantRaw,
			merchantName: row.merchantName,
			category: row.category,
			occurredAt: row.occurredAt.toISOString(),
			source: row.source,
		},
		date,
		context: buildContext({
			transaction: row,
			...nearby(raw, row.occurredAt.getTime()),
			transactions: rows,
		}),
	}));
	return {
		from,
		to,
		transactions,
		events: raw.events,
		goals: [...raw.goals].sort((a, b) => a.id.localeCompare(b.id)),
		reflections: raw.reflections,
		purchaseContext: new Map(
			(raw.purchaseContexts ?? []).map((c) => [c.transactionId, c.kind]),
		),
		lateContextIds: new Set(raw.lateContextIds ?? []),
		tripDays: raw.tripDays,
		fine: raw.finePatterns,
		saving: raw.saving ?? null,
	};
}

const toScoreReflection = (r: DayReflection): ScoreReflection => ({
	checkId: r.checkId,
	category: r.category,
	alignment: r.alignment,
	decision: r.decision,
	total: r.total,
	reason: r.reason,
	reflectedAt: r.reflectedAt,
});

/** Pure: the engine input for reviewing `date` (which must lie inside the window). */
export function scoreInputFor(
	w: ReviewWindow,
	date: string,
	seams: ReviewSeams = {},
): ScoreInput {
	const start = addDays(date, -LOOKBACK_DAYS);
	const inDay = (d: string) => d >= start && d <= date;
	const txs = w.transactions.filter((x) => inDay(x.date));
	const transactions = txs.map((x) => x.transaction);
	const detectExceptions =
		seams.exceptionDays ??
		(w.eventKinds?.size
			? exceptionDaysWith(w.eventKinds)
			: detectExceptionDays);
	const base: ScoreInput = {
		date,
		timeZone: REVIEW_TIME_ZONE,
		transactions,
		contexts: txs.map((x) => x.context),
		goals: w.goals,
		reflections: w.reflections
			.filter((r) => inDay(localParts(r.reflectedAt, REVIEW_TIME_ZONE).date))
			.map(toScoreReflection),
		purchaseContext: kindsFor(
			w,
			transactions.map((t) => t.id),
		),
		exceptionDays: withTripDays(
			detectExceptions(w.events, REVIEW_TIME_ZONE),
			w.tripDays,
		).filter((e) => inDay(e.date)),
		fixedCosts: {
			transactionIds: detectFixedCosts(transactions, REVIEW_TIME_ZONE),
		},
		// AI goal matching (#65): purchases the AI decided; the rules do the rest.
		goalMatches: goalMatchesFor(transactions, w.goals, w.goalDecisions),
		...hardDayFor(w, date, txs),
		...(w.saving
			? { saving: savingFor(w.goals, w.saving, addDays(date, 1)) }
			: {}),
	};
	if (!w.fine?.length) return base;
	const { kinds, labels } = fineKinds(base, w.fine);
	const stored = base.purchaseContext ?? {};
	const fineIds = Object.keys(labels)
		.filter((id) => !w.purchaseContext?.has(id))
		.sort();
	if (fineIds.length === 0) return base;
	const ids = [...Object.keys(stored), ...fineIds].sort();
	return {
		...base,
		purchaseContext: Object.fromEntries(
			ids.map((id) => [id, stored[id] ?? kinds[id]]),
		),
		fineLabels: Object.fromEntries(fineIds.map((id) => [id, labels[id]])),
	};
}

/**
 * #145: the reviewed day's hard-day marks from stored decisions; absent when
 * none. A purchase that belongs to one of the user's hard-day habits (the
 * care patterns, `isRecurringHardDayHabit`) is not excused again.
 */
function hardDayFor(
	w: ReviewWindow,
	date: string,
	txs: WindowTransaction[],
): Pick<ScoreInput, "hardDay"> {
	if (!w.hardDays?.size) return {};
	const decisions = new Map([...w.hardDays].map(([id, d]) => [id, d.p]));
	let memo: { load: ReturnType<typeof dayLoad> } | null = null;
	const load = () => {
		memo ??= {
			load: dayLoad({ date, events: w.events, timeZone: REVIEW_TIME_ZONE }),
		};
		return memo.load;
	};
	const habits = w.hardDayHabits ?? [];
	let kinds: Set<HardDayKind> | null = null;
	const marks = hardDayMarks({
		purchases: txs
			.filter((x) => x.date === date)
			.map((x) => ({
				id: x.transaction.id,
				category: categoryKey(x.transaction.category),
			})),
		decisions,
		load,
		isHabit: (category) => {
			if (!habits.length) return false;
			kinds ??= hardDayKinds(load());
			return isRecurringHardDayHabit({ category, date, day: kinds, habits });
		},
	});
	return Object.keys(marks).length ? { hardDay: marks } : {};
}

/** One query per table for every day the engine can look at when reviewing `from`…`to`. */
export async function loadRawWindow(
	userId: string,
	from: string,
	to: string,
): Promise<RawWindow> {
	const start = addDays(from, -LOOKBACK_DAYS);
	// UTC bounds with a day of slack each side; local days are filtered in buildWindow.
	const lo = new Date(`${addDays(start, -1)}T00:00:00Z`);
	const hi = new Date(`${addDays(to, 2)}T00:00:00Z`);
	const eventsHi = new Date(`${addDays(to, EVENTS_AHEAD_DAYS + 1)}T00:00:00Z`);
	const [stored, events, workouts, goals, reflections, shares] =
		await Promise.all([
			db.query.transactions.findMany({
				where: (t, { and, eq, gte, lt }) =>
					and(
						eq(t.userId, userId),
						gte(t.occurredAt, lo),
						lt(t.occurredAt, hi),
					),
			}),
			db.query.calendarEvents.findMany({
				columns: {
					id: true,
					kind: true,
					title: true,
					startsAt: true,
					endsAt: true,
				},
				where: (e, { and, eq, gte, lt }) =>
					and(
						eq(e.userId, userId),
						lt(e.startsAt, eventsHi),
						gte(e.endsAt, lo),
					),
			}),
			db.query.workouts.findMany({
				columns: { startedAt: true, endedAt: true },
				where: (x, { and, eq, gte, lt }) =>
					and(eq(x.userId, userId), gte(x.startedAt, lo), lt(x.startedAt, hi)),
			}),
			getUserGoals(userId),
			getReflectionsInRange(userId, start, to, REVIEW_TIME_ZONE),
			sharesOf(userId),
		]);
	const transactions = yourPart(stored, shares);
	const dateOnly = await dateOnlyIds(transactions.map((t) => t.id));
	const frozen = await frozenCategories(userId);
	// #65: the user's answers to "what was going on?" (kinds and whether answered).
	const contextRows = await db
		.select({
			transactionId: purchaseContext.transactionId,
			kind: purchaseContext.kind,
			note: purchaseContext.note,
			late: purchaseContext.late,
			scoredKind: purchaseContext.scoredKind,
		})
		.from(purchaseContext)
		.where(eq(purchaseContext.userId, userId))
		.then((rows) => ({
			lateIds: rows
				.filter((r) => r.late && (r.kind || r.note))
				.map((r) => r.transactionId),
			rows: rows
				// A late answer never moves a settled score: the kind that counted then does.
				.map((r) => ({
					transactionId: r.transactionId,
					kind: r.late ? r.scoredKind : r.kind,
					late: r.late,
				}))
				// A late row that counted nothing is like no answer at all.
				.filter((r) => !(r.late && r.kind === null))
				.map(({ transactionId, kind }) => ({ transactionId, kind })),
		}));
	const lateContextIds = contextRows.lateIds;
	const purchaseContexts = contextRows.rows;
	// #235: a shop that serves a goal counts as planned, unless answered.
	const said = new Set(purchaseContexts.map((c) => c.transactionId));
	for (const id of await towardGoalIds(userId, transactions).catch(() => []))
		if (!said.has(id))
			purchaseContexts.push({ transactionId: id, kind: "planned" });
	const finePatterns = (
		await db
			.select({ key: patterns.key, data: patterns.data })
			.from(patterns)
			.where(and(eq(patterns.userId, userId), eq(patterns.verdict, "fine")))
	).map((r) => ({
		key: r.key,
		category: (r.data as StoredData).category,
		situation: (r.data as StoredData).situation,
	}));
	const saving = await loadSaving(userId).catch(() => {
		console.warn("[review] savings not read");
		return null;
	});
	const tripDays = await loadTripDays(userId, start, to).catch(() => []);
	return {
		transactions: transactions.map((t) => ({
			...t,
			// A settled day is scored with the category it settled with.
			...(frozen.has(t.id) ? { category: frozen.get(t.id) ?? null } : {}),
			dateOnly: dateOnly.has(t.id),
		})),
		events,
		workouts,
		goals,
		reflections,
		purchaseContexts,
		lateContextIds,
		finePatterns,
		saving,
		tripDays,
	};
}

/**
 * The window plus the AI's decisions (#65): stored ones reused, the
 * undecided asked and awaited (see `ai-decide.ts`), per the user's switches.
 */
export async function loadReviewWindow(
	userId: string,
	from: string,
	to: string,
	deps: AiDecideDeps = {},
): Promise<ReviewWindow> {
	// Calendar links older than 6 h are re-fetched first (≤ 3 s, never fails).
	await refreshStaleCalendars(userId, { fetcher: fetchCalendar });
	const [raw, settings] = await Promise.all([
		loadRawWindow(userId, from, to),
		privacySettings(userId),
	]);
	const w = buildWindow(raw, from, to);
	// #199: the AI sees no private person's name; the user's own window keeps it.
	const seen = maskPeople(
		w.transactions.map((x) => x.transaction),
		await hiddenKeys(userId),
	);
	const forAi = {
		...w,
		transactions: w.transactions.map((x, i) => ({
			...x,
			transaction: seen[i] ?? x.transaction,
		})),
	};
	return { ...w, ...(await aiDecisions(userId, forAi, settings, deps)) };
}

export async function loadStoredWindow(
	userId: string,
	from: string,
	to: string,
	deps: {
		store?: AiDecisionStore;
		hardDayStore?: HardDayStore;
		patternStore?: Pick<PatternStore, "list">;
	} = {},
): Promise<ReviewWindow> {
	const [raw, settings] = await Promise.all([
		loadRawWindow(userId, from, to),
		privacySettings(userId),
	]);
	const w = buildWindow(raw, from, to);
	return {
		...w,
		...(await storedDecisions(
			userId,
			w,
			settings,
			deps.store,
			deps.hardDayStore,
			deps.patternStore,
		)),
	};
}

export type TimelineItem = Transaction & {
	context: ContextSnapshot;
	fixedCost: boolean;
	/** #102: the saved answer's kind (null: a note only); absent when unanswered. */
	contextKind?: PurchaseContextKind | null;
	/** #145: Moosa's own "Rough day" for a demanding day; absent once the user picked a kind. */
	autoContext?: AutoContext;
};

/** The reviewed day's transactions, oldest first, with their context. */
export function timelineFor(
	w: ReviewWindow,
	input: ScoreInput,
): TimelineItem[] {
	const fixed = new Set(input.fixedCosts?.transactionIds ?? []);
	return w.transactions
		.filter((x) => x.date === input.date)
		.map((x) => {
			const id = x.transaction.id;
			const answered = w.purchaseContext?.has(id) ?? false;
			const mark = input.hardDay?.[id];
			// #183: the same order as the engine (score/days.ts): the user's own
			// kind, then a "Fine for me" pattern (both in input.purchaseContext),
			// then Moosa's hard-day guess.
			const auto =
				mark?.band === "excuse" && !input.purchaseContext?.[id]
					? {
							kind: "rough_day" as const,
							by: "ai" as const,
							source: w.hardDays?.get(id)?.source ?? "model",
							reason: mark.reason,
						}
					: null;
			return {
				...x.transaction,
				context: x.context,
				fixedCost: fixed.has(id),
				...(answered
					? { contextKind: w.purchaseContext?.get(id) ?? null }
					: {}),
				...(auto ? { autoContext: auto } : {}),
			};
		});
}
