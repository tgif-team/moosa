import { createHash } from "node:crypto";
import {
	type CreateGoal,
	createGoalSchema,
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
import { getUserGoals } from "../pause/goals";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";
import { median, sum, toMoney } from "../score/util";
import { careSentence } from "./care";
import { coveringGoalId } from "./covered";
import {
	type Explainer,
	type ExplainInput,
	explainer,
	explainInput,
	guardSentence,
	ruleSentence,
} from "./explain";
import { enoughEvidence } from "./similar";
import {
	dbPatternStore,
	dbPurchases,
	fineCategoriesOf,
	type PatternStore,
	type StoredPattern,
} from "./store";
import type { DetectedPattern, Detection } from "./types";

/** Bump when the detector's rules change, to recompute stored results. */
export const PATTERNS_VERSION = "patterns-v5";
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
};

const sha = (value: unknown) =>
	createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Changes when anything the detector reads changes, and once a day. */
export function fingerprint(raw: RawWindow, today: string): string {
	// The database returns rows in no fixed order.
	const sorted = Object.fromEntries(
		Object.entries(raw).map(([name, rows]) => [
			name,
			(rows as unknown[]).map((r) => JSON.stringify(r)).sort(),
		]),
	);
	return sha([PATTERNS_VERSION, today, sorted]);
}

const wordingHash = (input: ExplainInput) => sha([PATTERNS_VERSION, input]);

/** A stored row with its purchases joined back in. */
type Row = Omit<StoredPattern, "data"> & { data: DetectedPattern };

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
	});
	return parsed.success ? parsed.data : null;
}

const WEEKDAY_PLURALS = {
	mon: "Mondays",
	tue: "Tuesdays",
	wed: "Wednesdays",
	thu: "Thursdays",
	fri: "Fridays",
	sat: "Saturdays",
	sun: "Sundays",
} as const;

const FOOD_OUT = new Set(["fast_food", "delivery", "restaurant"]);

/**
 * A Swap goal for the editor. Nothing is saved here. The `situation` is one the
 * score engine reads (`score/match.ts`), and the words say what it counts,
 * which is not always the whole pattern.
 */
export function swapDraft(
	p: Pick<Pattern, "situation" | "category">,
): CreateGoal {
	const { kind, label, weekday } = p.situation;
	const prefer = FOOD_OUT.has(p.category)
		? "groceries"
		: "something I planned ahead";
	// In words ("fast food"): people read and edit it, and the score matches
	// the words to the same category (a key outside the presets by its name).
	const avoid = p.category.replace(/_/g, " ");
	const choose = `I'd like to choose ${prefer} over ${avoid}`;
	let situation = label;
	let originalWords = `On ${label}, ${choose}.`;
	if (kind === "long_weekday" && weekday) {
		// The engine's "long day" is longer than the detector's, so the goal
		// counts every such weekday.
		situation = WEEKDAY_PLURALS[weekday];
		originalWords = `On ${situation}, ${choose}.`;
	} else if (kind === "long_day") {
		originalWords = `On days with 7 or more booked hours, ${choose}.`;
	} else if (kind === "deadline") {
		// The engine counts the 48 hours before a deadline, not only its day.
		originalWords = `When a deadline is within two days, ${choose}.`;
	} else if (kind === "time_of_day") {
		originalWords = `${label === "nights" ? "At night" : `In the ${label}`}, ${choose}.`;
	} else if (kind === "long_since_food") {
		// The engine has no "hours since food", so this one counts every day.
		situation = "any day";
		originalWords = `On any day, ${choose}.`;
	}
	return createGoalSchema.parse({
		type: "swap",
		originalWords,
		situation,
		avoid,
		prefer,
	});
}

/**
 * The stored result with its purchases read back. One deleted since (a bank
 * disconnect) is dropped and the counts are taken again from what is left;
 * `holds` is false when that no longer meets the 3-and-60% rule.
 */
function joined(
	row: StoredPattern,
	byId: Map<string, Transaction>,
): { data: DetectedPattern; holds: boolean } {
	let missing = false;
	const evidence = row.data.evidence.flatMap(({ date, transactionIds }) => {
		const found = (transactionIds ?? []).flatMap((id) => byId.get(id) ?? []);
		if (found.length !== transactionIds?.length) missing = true;
		return found.length ? [{ date, transactions: found }] : [];
	});
	const data: DetectedPattern = { ...row.data, evidence };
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
		const due = rows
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
			const fine = fineCategoriesOf(all);
			const shown = all.filter((r) => r.active && !fine.has(r.data.category));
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
		 * Saves "fine" or takes the answer back ("none"). Null when the user has
		 * no such pattern.
		 */
		async verdict(
			userId: string,
			id: string,
			verdict: PatternVerdictInput["verdict"],
		): Promise<PatternVerdictResponse | null> {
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
	};
}

export type PatternService = ReturnType<typeof makePatternService>;
