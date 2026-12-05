import { and, db, eq, patternRuns, patterns, sql } from "@moosa/db";
import type { PatternVerdict } from "@moosa/shared";
import type { DetectedPattern, Detection } from "./types";

export type Wording = {
	/** Hash of the model input the answer belongs to. */
	hash: string;
	/** Null when the model gave nothing usable. */
	sentence: string | null;
	askedAt: string;
};

export type StoredPattern = {
	id: string;
	key: string;
	active: boolean;
	verdict: PatternVerdict;
	data: DetectedPattern;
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
	saveWording(userId: string, id: string, wording: Wording): Promise<void>;
};

const toStored = (row: typeof patterns.$inferSelect): StoredPattern => ({
	id: row.id,
	key: row.key,
	active: row.active,
	verdict: row.verdict,
	data: row.data as unknown as DetectedPattern,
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
			// A pattern that is gone keeps its verdict, not its purchases.
			await tx
				.update(patterns)
				.set({
					active: false,
					data: sql`jsonb_set(${patterns.data}, '{evidence}', '[]'::jsonb)`,
				})
				.where(eq(patterns.userId, userId));
			if (found.length)
				await tx
					.insert(patterns)
					.values(
						found.map((p) => ({
							userId,
							key: p.key,
							data: p as unknown as Record<string, unknown>,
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
			.where(eq(patterns.userId, userId));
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

	async saveWording(userId, id, wording) {
		await db.update(patterns).set({ wording }).where(mine(userId, id));
	},
};

export type FineOutcome = Pick<
	DetectedPattern,
	"key" | "category" | "situation"
>;

/**
 * What the user marked "fine for me", for the nudges (#57): never nudge about
 * these. Kept even after a pattern stops being detected.
 */
export async function fineOutcomes(
	userId: string,
	store: Pick<PatternStore, "list"> = dbPatternStore,
): Promise<FineOutcome[]> {
	return (await store.list(userId))
		.filter((p) => p.verdict === "fine")
		.map(({ key, data }) => ({
			key,
			category: data.category,
			situation: data.situation,
		}));
}
