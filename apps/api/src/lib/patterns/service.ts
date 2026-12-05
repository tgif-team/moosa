import { createHash } from "node:crypto";
import {
	type CreateGoal,
	createGoalSchema,
	type Pattern,
	type PatternsResponse,
	type PatternVerdictInput,
	type PatternVerdictResponse,
	patternSchema,
} from "@moosa/shared";
import { fetchCalendar } from "../calendar/fetch";
import { refreshStaleCalendars } from "../calendar/store";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";
import {
	type Explainer,
	type ExplainInput,
	explainer,
	explainInput,
	guardSentence,
	ruleSentence,
} from "./explain";
import { dbPatternStore, type PatternStore, type StoredPattern } from "./store";
import type { Detection } from "./types";

/** Bump when the detector's rules change, to recompute stored results. */
export const PATTERNS_VERSION = "patterns-v1";
/** All model calls of one request together. */
export const EXPLAIN_BUDGET_MS = 3000;
/** The rest are worded on a later load. */
const MAX_ASKS = 6;
/** A model answer that was missing or refused is not asked for again sooner. */
const RETRY_AFTER_MS = 10 * 60_000;

export type PatternDeps = {
	store: PatternStore;
	loadRaw: (userId: string, today: string) => Promise<RawWindow>;
	detect: (raw: RawWindow, now: Date) => Detection;
	explainer: { write: Explainer; readonly isLive: boolean };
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

/** The cached model sentence for the current numbers, else the rule's. */
function storedSentence(row: StoredPattern): string {
	const input = explainInput(row.data);
	const cached =
		input && row.wording?.hash === wordingHash(input)
			? row.wording.sentence
			: null;
	return cached ?? ruleSentence(row.data);
}

function toWire(row: StoredPattern, sentence: string): Pattern | null {
	// Parsing drops the detector's `key`; a row that no longer fits is skipped.
	const parsed = patternSchema.safeParse({
		...row.data,
		id: row.id,
		sentence,
		verdict: row.verdict,
	});
	return parsed.success ? parsed.data : null;
}

const FOOD_OUT = new Set(["fast_food", "delivery", "restaurant"]);

/** A Swap goal for the editor. Nothing is saved here. */
export function swapDraft(
	p: Pick<Pattern, "situation" | "category">,
): CreateGoal {
	const { kind, label } = p.situation;
	const prefer = FOOD_OUT.has(p.category)
		? "groceries"
		: "something I planned ahead";
	const avoidWords = p.category.replace(/_/g, " ");
	let when = `On ${label}`;
	if (kind === "time_of_day")
		when = label === "nights" ? "At night" : `In the ${label}`;
	return createGoalSchema.parse({
		type: "swap",
		originalWords: `${when}, I'd like to choose ${prefer} over ${avoidWords}.`,
		// The score engine reads "long day", not "long Tuesdays"; without it the
		// goal would count on every day.
		situation: kind === "long_weekday" ? `${label} (long day)` : label,
		avoid: p.category,
		prefer,
	});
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
		explainer,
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
		rows: StoredPattern[],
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
			const rows = (await deps.store.list(userId))
				.filter((r) => r.active && r.verdict !== "fine")
				.sort(
					(a, b) =>
						Number(b.data.weeklyCost.amount) -
							Number(a.data.weeklyCost.amount) || a.key.localeCompare(b.key),
				);
			const sentences = await word(userId, rows, now);
			return {
				patterns: rows.flatMap((row) => {
					const wire = toWire(row, sentences.get(row.id) as string);
					return wire ? [wire] : [];
				}),
				learning: run.learning,
			};
		},

		/** Null when the user has no such pattern. */
		async verdict(
			userId: string,
			id: string,
			verdict: PatternVerdictInput["verdict"],
		): Promise<PatternVerdictResponse | null> {
			const row = await deps.store.setVerdict(userId, id, verdict);
			const pattern = row && toWire(row, storedSentence(row));
			if (!pattern) return null;
			return {
				pattern,
				draft: verdict === "fine" ? null : swapDraft(pattern),
			};
		},
	};
}

export type PatternService = ReturnType<typeof makePatternService>;
