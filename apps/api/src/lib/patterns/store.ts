import { and, db, eq, goals, patternRuns, patterns, sql } from "@moosa/db";
import {
	type CreateGoal,
	type Goal,
	goalSchema,
	type PatternVerdict,
	type Transaction,
} from "@moosa/shared";
import { sharesOf, yourPart } from "../money/splits";
import type { HardDayHabit } from "./care";
import type { DetectedPattern, Detection } from "./types";

export type Wording = {
	/** Hash of the model input the answer belongs to. */
	hash: string;
	/** Null when the model gave nothing usable. */
	sentence: string | null;
	askedAt: string;
};

/**
 * Evidence is kept as ids and joined at read: no copy outlives a purchase.
 * `occasions` (#204) is missing on rows stored before it and on patterns no
 * longer detected.
 */
export type StoredData = Omit<DetectedPattern, "evidence" | "occasions"> & {
	evidence: { date: string; transactionIds: string[] }[];
	occasions?: DetectedPattern["occasions"];
};

export const toStoredData = ({
	evidence,
	...rest
}: DetectedPattern): StoredData => ({
	...rest,
	evidence: evidence.map((e) => ({
		date: e.date,
		transactionIds: e.transactions.map((t) => t.id),
	})),
});

export type StoredPattern = {
	id: string;
	key: string;
	active: boolean;
	verdict: PatternVerdict;
	data: StoredData;
	wording: Wording | null;
};

export type PatternRun = { fingerprint: string; learning: boolean };

export type PatternStore = {
	getRun(userId: string): Promise<PatternRun | null>;
	/** Replaces the user's detection result; ids, verdicts and wording stay. */
	saveRun(
		userId: string,
		fingerprint: string,
		detection: Detection,
		now: Date,
	): Promise<void>;
	/** Every row, no longer detected ones included. */
	list(userId: string): Promise<StoredPattern[]>;
	/** Null when the user has no pattern with this id. */
	setVerdict(
		userId: string,
		id: string,
		verdict: PatternVerdict,
	): Promise<StoredPattern | null>;
	/**
	 * Saves the goal and the answer that led to it in one go. Null, and no
	 * goal saved, when the user has no pattern with this id.
	 */
	saveGoal(
		userId: string,
		id: string,
		verdict: "yes" | "tweak",
		goal: CreateGoal,
	): Promise<{ row: StoredPattern; goal: Goal } | null>;
	saveWording(userId: string, id: string, wording: Wording): Promise<void>;
};

const toStored = (row: typeof patterns.$inferSelect): StoredPattern => ({
	id: row.id,
	key: row.key,
	active: row.active,
	verdict: row.verdict,
	data: row.data as unknown as StoredData,
	wording: row.wording as unknown as Wording | null,
});

const mine = (userId: string, id: string) =>
	and(eq(patterns.id, id), eq(patterns.userId, userId));

export const dbPatternStore: PatternStore = {
	async getRun(userId) {
		const [row] = await db
			.select({
				fingerprint: patternRuns.fingerprint,
				learning: patternRuns.learning,
			})
			.from(patternRuns)
			.where(eq(patternRuns.userId, userId));
		return row ?? null;
	},

	async saveRun(userId, fingerprint, detection, now) {
		// One row per key: Postgres refuses to upsert the same row twice at once.
		const found = [
			...new Map(detection.patterns.map((p) => [p.key, p])).values(),
		];
		await db.transaction(async (tx) => {
			// Two runs for one user must not interleave.
			await tx.execute(
				sql`select pg_advisory_xact_lock(hashtextextended(${`patterns:${userId}`}, 0))`,
			);
			// A pattern that is gone keeps its verdict, not its purchases, nor
			// the days they were on (#204).
			await tx
				.update(patterns)
				.set({
					active: false,
					data: sql`jsonb_set(${patterns.data}, '{evidence}', '[]'::jsonb) - 'occasions'::text`,
				})
				.where(eq(patterns.userId, userId));
			if (found.length)
				await tx
					.insert(patterns)
					.values(
						found.map((p) => ({
							userId,
							key: p.key,
							data: toStoredData(p) as unknown as Record<string, unknown>,
							updatedAt: now,
						})),
					)
					.onConflictDoUpdate({
						target: [patterns.userId, patterns.key],
						set: {
							active: true,
							data: sql`excluded.data`,
							updatedAt: now,
						},
					});
			const run = {
				fingerprint,
				learning: detection.learning,
				computedAt: now,
			};
			await tx
				.insert(patternRuns)
				.values({ userId, ...run })
				.onConflictDoUpdate({ target: patternRuns.userId, set: run });
		});
	},

	async list(userId) {
		const rows = await db
			.select()
			.from(patterns)
			.where(eq(patterns.userId, userId))
			// Without an order Postgres may return rows differently after an
			// update, and the profile page's lines would swap places.
			.orderBy(patterns.key);
		return rows.map(toStored);
	},

	async setVerdict(userId, id, verdict) {
		const [row] = await db
			.update(patterns)
			.set({ verdict })
			.where(mine(userId, id))
			.returning();
		return row ? toStored(row) : null;
	},

	async saveGoal(userId, id, verdict, { type, originalWords, ...details }) {
		return db.transaction(async (tx) => {
			const [row] = await tx
				.update(patterns)
				.set({ verdict })
				.where(mine(userId, id))
				.returning();
			if (!row) return null;
			// As `routes/goals.ts` stores one: every other field in `details`.
			const [saved] = await tx
				.insert(goals)
				.values({ userId, type, originalWords, details })
				.returning();
			const goal = goalSchema.parse({
				...saved?.details,
				id: saved?.id,
				type,
				originalWords,
			});
			return { row: toStored(row), goal };
		});
	},

	async saveWording(userId, id, wording) {
		await db.update(patterns).set({ wording }).where(mine(userId, id));
	},
};

/** The user's purchases among `ids`; the deleted ones are simply missing. */
export async function dbPurchases(
	userId: string,
	ids: string[],
): Promise<Transaction[]> {
	if (!ids.length) return [];
	const [rows, shares] = await Promise.all([
		db.query.transactions.findMany({
			where: (t, { and, eq, inArray }) =>
				and(eq(t.userId, userId), inArray(t.id, ids)),
		}),
		sharesOf(userId),
	]);
	return yourPart(rows, shares).map((r) => ({
		id: r.id,
		money: { amount: r.amount, currency: r.currency },
		merchantRaw: r.merchantRaw,
		merchantName: r.merchantName,
		category: r.category,
		occurredAt: r.occurredAt.toISOString(),
		source: r.source,
	}));
}

export type FineOutcome = Pick<
	DetectedPattern,
	"key" | "category" | "situation"
>;

/** "Fine for me" is about the spending, so it covers the whole category. */
export const fineCategoriesOf = (rows: StoredPattern[]) =>
	new Set(rows.filter((r) => r.verdict === "fine").map((r) => r.data.category));

/**
 * Every pattern of a category the user marked "fine for me", whatever the
 * situation: never nudge about these. Kept even after a pattern stops being
 * detected.
 */
export async function fineOutcomes(
	userId: string,
	store: Pick<PatternStore, "list"> = dbPatternStore,
): Promise<FineOutcome[]> {
	const rows = await store.list(userId);
	const fine = fineCategoriesOf(rows);
	return rows
		.filter((r) => fine.has(r.data.category))
		.map(({ key, data }) => ({
			key,
			category: data.category,
			situation: data.situation,
		}));
}

/** The categories to stay quiet about, for the nudges (#57). */
export async function fineCategories(
	userId: string,
	store: Pick<PatternStore, "list"> = dbPatternStore,
): Promise<Set<string>> {
	return fineCategoriesOf(await store.list(userId));
}

/**
 * The user's hard-day habits (#145) for `isRecurringHardDayHabit`: hard-day
 * patterns still detected. A category the user marked "fine for me" is left
 * out: their answer wins, so the day may still explain it.
 */
export async function hardDayHabits(
	userId: string,
	store: Pick<PatternStore, "list"> = dbPatternStore,
): Promise<HardDayHabit[]> {
	const rows = await store.list(userId);
	const fine = fineCategoriesOf(rows);
	return rows
		.filter(
			(r) =>
				r.active &&
				r.data.care?.kind === "hard_day" &&
				!fine.has(r.data.category),
		)
		.map(({ data }) => ({
			category: data.category,
			situation: data.situation,
			care: data.care,
		}));
}
