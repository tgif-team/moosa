import {
	and,
	calendarEventKinds,
	db,
	eq,
	goalMatchDecisions,
	sql,
} from "@moosa/db";
import type { PrivacySettings } from "@moosa/shared";
import type { ZodType } from "zod";
import { askOrNull } from "../llm-seam";
import type { HardDayHabit } from "../patterns/care";
import {
	dbPatternStore,
	hardDayHabits,
	type PatternStore,
} from "../patterns/store";
import { SCORE_TIME_ZONE } from "../score/index";
import {
	type EventForAi,
	EXCEPTION_TASK,
	exceptionCandidates,
	exceptionPrompt,
	exceptionSchema,
	readExceptionAnswer,
	titleHash,
} from "./exception-ai";
import { detectFixedCosts } from "./fixed-costs";
import {
	GOAL_MATCH_TASK,
	type GoalDecision,
	type GoalDecisions,
	goalCandidates,
	goalMatchPrompt,
	goalMatchSchema,
	goalWordsHash,
	readGoalAnswer,
} from "./goal-ai";
import {
	dbHardDayStore,
	decideHardDays,
	type HardDayDecisions,
	type HardDayDeps,
	type HardDayStore,
	hardDaysOf,
} from "./hard-day";
import type { ReviewWindow } from "./load";

/**
 * The AI decisions a review load needs (issue #65), done in full while the
 * review loads (no time budget yet; each call has the client's own 10 s
 * budget, so a hung model cannot hang the request): stored decisions are
 * reused, and at most one call for unclear goal matches and one for
 * undecided calendar titles run, side by side.
 *
 * - Goal matching follows "Let the AI read your purchase details"
 *   (`aiUsesPurchaseDetails`). Off: the rules decide everything, stored
 *   decisions are ignored.
 * - Exception days follow "Let the AI read your calendar"
 *   (`aiUsesCalendar`). Off: the keyword list only.
 *
 * With no MISTRAL_API_KEY nothing is asked; decisions stored earlier still
 * hold, so a score does not move when the key goes away.
 */

export type AiAsk = <T>(opts: {
	task: string;
	input: Record<string, unknown>;
	schema: ZodType<T>;
}) => Promise<T | null>;

export type StoredGoalDecision = {
	transactionId: string;
	goalId: string;
	wordsHash: string;
	counts: boolean;
	side: "avoid" | "prefer" | null;
};

export type StoredEventKind = {
	eventId: string;
	titleHash: string;
	kind: string;
};

export type AiDecisionStore = {
	goalDecisions(userId: string): Promise<StoredGoalDecision[]>;
	/** Inserts; a row that already exists keeps its first decision. */
	saveGoalDecisions(userId: string, rows: StoredGoalDecision[]): Promise<void>;
	eventKinds(userId: string): Promise<StoredEventKind[]>;
	/** Inserts (first decision wins) and deletes rows for events that no longer exist. */
	saveEventKinds(userId: string, rows: StoredEventKind[]): Promise<void>;
};

export type AiDecideDeps = {
	ask?: AiAsk;
	store?: AiDecisionStore;
	/** #145: the decision model and the store for hard-day decisions. */
	hardDay?: HardDayDeps;
	/** #145: where the user's hard-day habits (care patterns) are read. */
	patterns?: Pick<PatternStore, "list">;
};

export const dbDecisionStore: AiDecisionStore = {
	async goalDecisions(userId) {
		const rows = await db
			.select()
			.from(goalMatchDecisions)
			.where(eq(goalMatchDecisions.userId, userId));
		return rows.map((r) => ({
			transactionId: r.transactionId,
			goalId: r.goalId,
			wordsHash: r.wordsHash,
			counts: r.counts,
			side: r.side ?? null,
		}));
	},
	async saveGoalDecisions(userId, rows) {
		if (rows.length === 0) return;
		await db
			.insert(goalMatchDecisions)
			.values(rows.map((r) => ({ ...r, userId })))
			.onConflictDoNothing();
	},
	async eventKinds(userId) {
		return db
			.select({
				eventId: calendarEventKinds.eventId,
				titleHash: calendarEventKinds.titleHash,
				kind: calendarEventKinds.kind,
			})
			.from(calendarEventKinds)
			.where(eq(calendarEventKinds.userId, userId));
	},
	async saveEventKinds(userId, rows) {
		if (rows.length > 0)
			await db
				.insert(calendarEventKinds)
				.values(rows.map((r) => ({ ...r, userId })))
				.onConflictDoNothing();
		await db
			.delete(calendarEventKinds)
			.where(
				and(
					eq(calendarEventKinds.userId, userId),
					sql`not exists (select 1 from calendar_events e where e.id = ${calendarEventKinds.eventId})`,
				),
			);
	},
};

const defaultAsk: AiAsk = (opts) => askOrNull(opts);

/**
 * #145: where hard-day decisions are kept. The one given, else the
 * database's when the goal and event decisions use the database too; a
 * custom decision store without one given means no hard-day decisions.
 */
function hardDayStoreFor(
	store: AiDecisionStore | undefined,
	explicit: HardDayStore | undefined,
): HardDayStore | null {
	if (explicit) return explicit;
	return !store || store === dbDecisionStore ? dbHardDayStore : null;
}

export type AiDecisions = {
	goalDecisions?: GoalDecisions;
	eventKinds?: Map<string, string | null>;
	/** #145: stored hard-day decisions for the window's purchases. */
	hardDays?: HardDayDecisions;
	/** #145: the user's hard-day habits, read with the decisions. */
	hardDayHabits?: HardDayHabit[];
};

/**
 * #145: where hard-day habits are read: the explicit store, else the
 * database when hard-day decisions come from the database too; else none
 * (a test with its own stores never reaches the database).
 */
function patternStoreFor(
	hardDayStore: HardDayStore,
	explicit: Pick<PatternStore, "list"> | undefined,
): Pick<PatternStore, "list"> | null {
	if (explicit) return explicit;
	return hardDayStore === dbHardDayStore ? dbPatternStore : null;
}

/** The habits, only when some hard-day decision could be affected. */
async function habitsFor(
	userId: string,
	hardDays: HardDayDecisions,
	store: Pick<PatternStore, "list"> | null,
): Promise<HardDayHabit[] | undefined> {
	if (!store || hardDays.size === 0) return undefined;
	return hardDayHabits(userId, store);
}

/** Stored rows → decisions for the window's purchases and the goals' current words. */
function goalDecisionsOf(
	w: ReviewWindow,
	rows: StoredGoalDecision[],
): GoalDecisions {
	const goals = w.goals.filter((g) => g.type !== "save_toward");
	const hashes = new Map(goals.map((g) => [g.id, goalWordsHash(g)]));
	const inWindow = new Set(w.transactions.map((x) => x.transaction.id));
	const out: GoalDecisions = new Map();
	for (const r of rows) {
		if (!inWindow.has(r.transactionId)) continue;
		if (hashes.get(r.goalId) !== r.wordsHash) continue;
		const m = out.get(r.transactionId) ?? new Map<string, GoalDecision>();
		m.set(r.goalId, { counts: r.counts, side: r.side });
		out.set(r.transactionId, m);
	}
	return out;
}

/** Goal matches for the window: stored ones for the goals' current words, plus one call for the rest. */
export async function decideGoalMatches(
	userId: string,
	w: ReviewWindow,
	deps: Required<Pick<AiDecideDeps, "ask" | "store">>,
): Promise<GoalDecisions> {
	const goals = w.goals.filter((g) => g.type !== "save_toward");
	if (goals.length === 0 || w.transactions.length === 0) return new Map();
	const hashes = new Map(goals.map((g) => [g.id, goalWordsHash(g)]));
	const toMap = (rows: StoredGoalDecision[]) => goalDecisionsOf(w, rows);
	const stored = toMap(await deps.store.goalDecisions(userId));
	const transactions = w.transactions.map((x) => x.transaction);
	const candidates = goalCandidates(transactions, goals, {
		fixed: new Set(detectFixedCosts(transactions, SCORE_TIME_ZONE)),
		decided: stored,
	});
	if (candidates.length === 0) return stored;
	const prompt = goalMatchPrompt(candidates, goals);
	const answer = await deps.ask({
		task: GOAL_MATCH_TASK,
		input: prompt.input,
		schema: goalMatchSchema,
	});
	if (answer === null) return stored;
	const decided = readGoalAnswer(prompt, answer);
	if (decided.size === 0) return stored;
	const rows: StoredGoalDecision[] = [];
	for (const [transactionId, m] of decided)
		for (const [goalId, d] of m)
			rows.push({
				transactionId,
				goalId,
				wordsHash: hashes.get(goalId) as string,
				counts: d.counts,
				side: d.side,
			});
	await deps.store.saveGoalDecisions(userId, rows);
	// Read back: if another load stored a pair first, its answer is the one kept.
	return toMap(await deps.store.goalDecisions(userId));
}

/** eventId → AI kind (null for an ordinary day), for events the keywords miss. */
export async function decideEventKinds(
	userId: string,
	events: EventForAi[],
	around: Date,
	deps: Required<Pick<AiDecideDeps, "ask" | "store">>,
): Promise<Map<string, string | null>> {
	const withId = events.filter((e) => e.id);
	const stored = await deps.store.eventKinds(userId);
	const byHash = new Map(stored.map((r) => [r.titleHash, r.kind]));
	const fresh = new Map<string, string>();
	const candidates = exceptionCandidates(
		withId,
		new Set(byHash.keys()),
		around,
	);
	if (candidates.length > 0) {
		const prompt = exceptionPrompt(candidates);
		const answer = await deps.ask({
			task: EXCEPTION_TASK,
			input: prompt.input,
			schema: exceptionSchema,
		});
		if (answer !== null)
			for (const [hash, kind] of readExceptionAnswer(prompt.refs, answer))
				fresh.set(hash, kind);
	}
	const known = new Set(stored.map((r) => `${r.eventId}|${r.titleHash}`));
	const toSave: StoredEventKind[] = [];
	const out = new Map<string, string | null>();
	for (const e of withId) {
		const id = e.id as string;
		const hash = titleHash(e.title);
		const kind = byHash.get(hash) ?? fresh.get(hash);
		if (kind === undefined) continue;
		out.set(id, kind === "none" ? null : kind);
		if (!known.has(`${id}|${hash}`))
			toSave.push({ eventId: id, titleHash: hash, kind });
	}
	if (toSave.length > 0 || stored.length > 0)
		await deps.store.saveEventKinds(userId, toSave);
	return out;
}

/**
 * The decisions for a loaded window, per the user's two AI switches: goal
 * matches and event kinds side by side, then the hard-day decisions
 * (#145), which need both (they decide only purchases that cost points).
 */
export async function aiDecisions(
	userId: string,
	w: ReviewWindow,
	settings: PrivacySettings,
	deps: AiDecideDeps = {},
): Promise<AiDecisions> {
	const full = {
		ask: deps.ask ?? defaultAsk,
		store: deps.store ?? dbDecisionStore,
	};
	const around = new Date(`${w.to}T12:00:00Z`);
	const [goalDecisions, eventKinds] = await Promise.all([
		settings.aiUsesPurchaseDetails
			? decideGoalMatches(userId, w, full)
			: undefined,
		settings.aiUsesCalendar
			? decideEventKinds(userId, w.events as EventForAi[], around, full)
			: undefined,
	]);
	const hardDayStore = hardDayStoreFor(deps.store, deps.hardDay?.store);
	if (!hardDayStore) return { goalDecisions, eventKinds };
	const hardDays = await decideHardDays(
		userId,
		{ ...w, goalDecisions, eventKinds },
		settings,
		{ ...deps.hardDay, store: hardDayStore },
	);
	const hardDayHabits = await habitsFor(
		userId,
		hardDays,
		patternStoreFor(hardDayStore, deps.patterns),
	);
	return {
		goalDecisions,
		eventKinds,
		hardDays,
		...(hardDayHabits ? { hardDayHabits } : {}),
	};
}

/**
 * #102: the same two decisions from storage only: nothing is asked and
 * nothing is written, so it answers at once. Undecided purchases and
 * events stay with the rules, exactly as a full load would leave them when
 * the model gives no answer. Used where waiting is wrong (the score right
 * after a context answer); the next full load decides the rest.
 */
export async function storedDecisions(
	userId: string,
	w: ReviewWindow,
	settings: PrivacySettings,
	store: AiDecisionStore = dbDecisionStore,
	hardDayStore?: HardDayStore,
	patternStore?: Pick<PatternStore, "list">,
): Promise<AiDecisions> {
	const hd = hardDayStoreFor(store, hardDayStore);
	const [goalRows, eventRows, hardDayRows] = await Promise.all([
		settings.aiUsesPurchaseDetails ? store.goalDecisions(userId) : undefined,
		settings.aiUsesCalendar ? store.eventKinds(userId) : undefined,
		hd?.decisions(userId),
	]);
	let eventKinds: Map<string, string | null> | undefined;
	if (eventRows) {
		const byHash = new Map(eventRows.map((r) => [r.titleHash, r.kind]));
		eventKinds = new Map();
		for (const e of w.events as EventForAi[]) {
			if (!e.id) continue;
			const kind = byHash.get(titleHash(e.title));
			if (kind !== undefined)
				eventKinds.set(e.id, kind === "none" ? null : kind);
		}
	}
	const hardDays = hardDayRows ? hardDaysOf(w, hardDayRows) : undefined;
	// The same habits as the full load (`aiDecisions`), so GET and PUT agree.
	const hardDayHabits =
		hd && hardDays
			? await habitsFor(userId, hardDays, patternStoreFor(hd, patternStore))
			: undefined;
	return {
		goalDecisions: goalRows ? goalDecisionsOf(w, goalRows) : undefined,
		eventKinds,
		...(hardDays ? { hardDays } : {}),
		...(hardDayHabits ? { hardDayHabits } : {}),
	};
}
