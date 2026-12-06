import { createHash } from "node:crypto";
import {
	type Goal,
	type Pattern,
	type PatternDraftResponse,
	type PatternGoalInput,
	type PatternGoalResponse,
	type PatternsResponse,
	type PatternVerdictInput,
	type PatternVerdictResponse,
	patternSchema,
	type Transaction,
} from "@moosa/shared";
import { fetchCalendar } from "../calendar/fetch";
import { refreshStaleCalendars } from "../calendar/store";
import { nudgeTimeOf } from "../moosa/plan";
import { getUserGoals } from "../pause/goals";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";
import { median, sum, toMoney } from "../score/util";
import { privacySettings } from "../settings";
import { careSentence } from "./care";
import { coveringGoalId } from "./covered";
import {
	type Explainer,
	type ExplainInput,
	explainer,
	explainInput,
	guardSentence,
	ruleSentence,
	usesOf,
} from "./explain";
import { shopOf, streakOf, windowOf } from "./rhythm";
import { enoughEvidence } from "./similar";
import {
	dbPatternStore,
	dbPurchases,
	type PatternStore,
	type StoredPattern,
} from "./store";
import { swapDraft } from "./swap-draft";
import type { DetectedPattern, Detection } from "./types";

export { swapDraft };

/**
 * Bump when the detector's rules or output change, to recompute stored
 * results. v6: the occasions (#204). v7: life ↔ money situations (#239).
 */
export const PATTERNS_VERSION = "patterns-v7";
/** All model calls of one request together. */
export const EXPLAIN_BUDGET_MS = 3000;
/** The rest are worded on a later load. */
const MAX_ASKS = 6;
/** A model answer that was missing or refused is not asked for again sooner. */
const RETRY_AFTER_MS = 10 * 60_000;

export type PatternDeps = {
	store: PatternStore;
	loadRaw: (userId: string, today: string) => Promise<RawWindow>;
	/** The user's purchases among `ids` that still exist. */
	purchases: (userId: string, ids: string[]) => Promise<Transaction[]>;
	detect: (raw: RawWindow, now: Date) => Detection;
	explainer: { write: Explainer; readonly isLive: boolean };
	/** The user's goals, to tell which patterns one of them already covers. */
	goals: (userId: string) => Promise<Goal[]>;
	now: () => Date;
	budgetMs: number;
	/**
	 * "Let the AI read your calendar" (#239): off, a pattern found with the
	 * calendar keeps the rule's words and its situation never reaches the AI.
	 */
	aiUsesCalendar: (userId: string) => Promise<boolean>;
};

/** Fails closed: unread, the calendar's patterns stay with the rule's words. */
const calendarSwitch = async (userId: string) => {
	try {
		return (await privacySettings(userId)).aiUsesCalendar;
	} catch {
		return false;
	}
};

const sha = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Changes when anything the detector reads changes, and once a day. */
export function fingerprint(raw: RawWindow, today: string): string {
	// The database returns rows in no fixed order.
	const sorted = Object.fromEntries(
		Object.entries(raw)
			.filter(([, rows]) => Array.isArray(rows))
			.map(([name, rows]) => [
				name,
				(rows as unknown[]).map((r) => JSON.stringify(r)).sort(),
			]),
	);
	return sha([PATTERNS_VERSION, today, sorted]);
}

const wordingHash = (input: ExplainInput) => sha([PATTERNS_VERSION, input]);

/**
 * A stored row with its purchases joined back in. `occasions` stays optional:
 * rows stored before #204, and patterns no longer detected, have none.
 */
type Data = Omit<DetectedPattern, "occasions"> & {
	occasions?: DetectedPattern["occasions"];
};
type Row = Omit<StoredPattern, "data"> & { data: Data };

/**
 * The cached model sentence for the current numbers, else the rule's. Care
 * patterns (#145) keep their own credit-first words: never the model's.
 */
function storedSentence(row: Row): string {
	const care = careSentence(row.data);
	if (care) return care;
	const input = explainInput(row.data);
	const cached =
		input && row.wording?.hash === wordingHash(input)
			? row.wording.sentence
			: null;
	return cached ?? ruleSentence(row.data);
}

function toWire(
	row: Row,
	sentence: string,
	goals: readonly Goal[],
): Pattern | null {
	// Parsing drops the detector's `key`; a row that no longer fits is skipped.
	const parsed = patternSchema.safeParse({
		...row.data,
		id: row.id,
		sentence,
		verdict: row.verdict,
		coveredByGoalId: coveringGoalId(row.data, goals),
		uses: usesOf(row.data.situation),
		shop: shopOf(row.data.evidence),
		streak: streakOf(row.data.occasions),
		window: windowOf(row.data.situation, row.data.typicalTime),
	});
	if (!parsed.success) return null;
	return {
		...parsed.data,
		nudgeAt: nudgeTimeOf(parsed.data, [...goals]),
	};
}

/**
 * The stored result with its purchases read back. One deleted since (a bank
 * disconnect) is dropped and the counts are taken again from what is left;
 * `holds` is false when that no longer meets the 3-and-60% rule.
 */
function joined(
	row: StoredPattern,
	byId: Map<string, Transaction>,
): { data: Data; holds: boolean } {
	let missing = false;
	const evidence = row.data.evidence.flatMap(({ date, transactionIds }) => {
		const found = (transactionIds ?? []).flatMap((id) => byId.get(id) ?? []);
		if (found.length !== transactionIds?.length) missing = true;
		return found.length ? [{ date, transactions: found }] : [];
	});
	// An occasion whose purchases are all gone no longer happened (#204).
	const kept = new Set(evidence.map((e) => e.date));
	const occasions = row.data.occasions?.map((o) => ({
		...o,
		happened: o.happened && kept.has(o.date),
	}));
	const data: Data = { ...row.data, evidence, occasions };
	const holds = enoughEvidence(evidence.length, data.of);
	if (!missing || !holds) return { data, holds };
	const { currency } = data.weeklyCost;
	// The detector keeps one currency per pattern; never add across two.
	const perDay = evidence.map((e) =>
		sum(
			e.transactions
				.filter((t) => t.money.currency === currency)
				.map((t) => Number(t.money.amount)),
		),
	);
	return {
		data: {
			...data,
			matched: evidence.length,
			usualCost: toMoney(median(perDay) ?? 0, currency),
			weeklyCost: toMoney(sum(perDay) / (data.coveredDays / 7), currency),
		},
		holds,
	};
}

export function makePatternService(
	overrides: Partial<PatternDeps> & {
		detect: PatternDeps["detect"];
	},
) {
	const deps: PatternDeps = {
		store: dbPatternStore,
		loadRaw: async (userId, today) => {
			await refreshStaleCalendars(userId, { fetcher: fetchCalendar });
			return loadRawWindow(userId, today, today);
		},
		purchases: dbPurchases,
		explainer,
		goals: getUserGoals,
		now: () => new Date(),
		budgetMs: EXPLAIN_BUDGET_MS,
		aiUsesCalendar: calendarSwitch,
		...overrides,
	};
	// Two loads at once ask the model once.
	const asking = new Map<string, Promise<string | null>>();

	function ask(key: string, input: ExplainInput) {
		let running = asking.get(key);
		if (!running) {
			running = deps.explainer
				.write(input)
				.then((raw) => guardSentence(raw, input))
				.catch(() => null)
				.finally(() => asking.delete(key));
			asking.set(key, running);
		}
		return running;
	}

	/** Sentences by pattern id, within one shared time budget. */
	async function word(
		userId: string,
		rows: Row[],
		now: Date,
	): Promise<Map<string, string>> {
		const out = new Map(rows.map((r) => [r.id, storedSentence(r)]));
		if (!deps.explainer.isLive) return out;
		const calendar = await deps.aiUsesCalendar(userId);
		const due = rows
			.filter(
				(row) => calendar || !usesOf(row.data.situation).includes("calendar"),
			)
			.flatMap((row) => {
				const input = explainInput(row.data);
				if (!input) return [];
				const hash = wordingHash(input);
				const last = row.wording;
				if (
					last?.hash === hash &&
					(last.sentence !== null ||
						now.getTime() - Date.parse(last.askedAt) < RETRY_AFTER_MS)
				)
					return [];
				return [{ row, input, hash }];
			})
			.slice(0, MAX_ASKS);
		if (!due.length) return out;

		let timer: NodeJS.Timeout | undefined;
		const timeout = new Promise<null>((resolve) => {
			timer = setTimeout(resolve, deps.budgetMs, null);
		});
		try {
			await Promise.all(
				due.map(async ({ row, input, hash }) => {
					const sentence = await Promise.race([
						ask(`${row.id}:${hash}`, input),
						timeout,
					]);
					if (sentence) out.set(row.id, sentence);
					await deps.store.saveWording(userId, row.id, {
						hash,
						sentence,
						askedAt: now.toISOString(),
					});
				}),
			);
		} finally {
			clearTimeout(timer);
		}
		return out;
	}

	/**
	 * One pattern as it stands now. Answered even if purchases are gone since:
	 * the verdict is kept.
	 */
	async function current(userId: string, row: StoredPattern) {
		const [byId, goals] = await Promise.all([
			purchasesById(userId, [row]),
			deps.goals(userId),
		]);
		const { data } = joined(row, byId);
		const now = { ...row, data };
		return toWire(now, storedSentence(now), goals);
	}

	async function purchasesById(userId: string, rows: StoredPattern[]) {
		const ids = rows.flatMap((r) =>
			r.data.evidence.flatMap((e) => e.transactionIds ?? []),
		);
		return new Map((await deps.purchases(userId, ids)).map((t) => [t.id, t]));
	}

	return {
		/** Detects again first when the stored result is stale. */
		async list(userId: string): Promise<PatternsResponse> {
			const now = deps.now();
			const today = todayIn(now);
			const raw = await deps.loadRaw(userId, today);
			const print = fingerprint(raw, today);
			let run = await deps.store.getRun(userId);
			if (run?.fingerprint !== print) {
				const detection = deps.detect(raw, now);
				await deps.store.saveRun(userId, print, detection, now);
				run = { fingerprint: print, learning: detection.learning };
			}
			const all = await deps.store.list(userId);
			// #197: "Fine for me" hides the pattern it answered, as the score
			// covers only that one; other patterns of the category stay.
			// #239: "Not me" hides the pattern for good.
			const shown = all.filter(
				(r) => r.active && r.verdict !== "fine" && r.verdict !== "not_me",
			);
			const byId = await purchasesById(userId, shown);
			const rows = shown
				.flatMap((row) => {
					const { data, holds } = joined(row, byId);
					return holds ? [{ ...row, data }] : [];
				})
				.sort(
					(a, b) =>
						Number(b.data.weeklyCost.amount) -
							Number(a.data.weeklyCost.amount) || a.key.localeCompare(b.key),
				);
			const sentences = await word(userId, rows, now);
			return {
				patterns: rows.flatMap((row) => {
					const wire = toWire(row, sentences.get(row.id) as string, raw.goals);
					return wire ? [wire] : [];
				}),
				learning: run.learning,
			};
		},

		/**
		 * Saves "fine" or "not_me", or takes the answer back ("none"). Null when the user has
		 * no such pattern.
		 */
		async verdict(
			userId: string,
			id: string,
			verdict: PatternVerdictInput["verdict"],
		): Promise<PatternVerdictResponse | null> {
			// #197: check the row still makes a pattern before saving anything.
			const before = (await deps.store.list(userId)).find((r) => r.id === id);
			if (!before || !(await current(userId, { ...before, verdict })))
				return null;
			const row = await deps.store.setVerdict(userId, id, verdict);
			if (!row) return null;
			const pattern = await current(userId, row);
			return pattern ? { pattern } : null;
		},

		/** A Swap goal for Yes or Tweak. Nothing is saved. */
		async draft(
			userId: string,
			id: string,
		): Promise<PatternDraftResponse | null> {
			const row = (await deps.store.list(userId)).find((r) => r.id === id);
			if (!row) return null;
			const pattern = await current(userId, row);
			return pattern ? { pattern, draft: swapDraft(pattern) } : null;
		},

		/** Yes or Tweak: the goal and the answer, saved together. */
		async saveGoal(
			userId: string,
			id: string,
			{ verdict, goal }: PatternGoalInput,
		): Promise<PatternGoalResponse | null> {
			const saved = await deps.store.saveGoal(userId, id, verdict, goal);
			if (!saved) return null;
			const pattern = await current(userId, saved.row);
			return pattern ? { pattern, goal: saved.goal } : null;
		},

		async clearVerdict(userId: string, id: string): Promise<boolean> {
			return (await deps.store.setVerdict(userId, id, "none")) !== null;
		},
	};
}

export type PatternService = ReturnType<typeof makePatternService>;
