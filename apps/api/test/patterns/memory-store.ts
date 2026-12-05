import { randomUUID } from "node:crypto";
import { type Goal, goalSchema } from "@moosa/shared";
import {
	type PatternStore,
	type StoredPattern,
	toStoredData,
} from "../../src/lib/patterns/store";

/** The database store's rules without a database. */
export function memoryStore() {
	const users = new Map<string, Map<string, StoredPattern>>();
	const runs = new Map<string, { fingerprint: string; learning: boolean }>();
	const goals = new Map<string, Goal[]>();
	/** The goals saved through `saveGoal`, oldest first. */
	const goalsOf = (userId: string) => goals.get(userId) ?? [];
	const rowsOf = (userId: string) => {
		let rows = users.get(userId);
		if (!rows) {
			rows = new Map();
			users.set(userId, rows);
		}
		return rows;
	};
	const byId = (userId: string, id: string) =>
		[...rowsOf(userId).values()].find((r) => r.id === id);
	const store: PatternStore = {
		async getRun(userId) {
			return runs.get(userId) ?? null;
		},
		async saveRun(userId, fingerprint, detection) {
			const rows = rowsOf(userId);
			for (const row of rows.values()) {
				row.active = false;
				const { occasions: _, ...data } = row.data;
				row.data = { ...data, evidence: [] };
			}
			for (const data of detection.patterns) {
				const old = rows.get(data.key);
				rows.set(data.key, {
					id: old?.id ?? randomUUID(),
					key: data.key,
					active: true,
					verdict: old?.verdict ?? "none",
					data: toStoredData(data),
					wording: old?.wording ?? null,
				});
			}
			runs.set(userId, { fingerprint, learning: detection.learning });
		},
		async list(userId) {
			return structuredClone([...rowsOf(userId).values()]);
		},
		async setVerdict(userId, id, verdict) {
			const row = byId(userId, id);
			if (!row) return null;
			row.verdict = verdict;
			return structuredClone(row);
		},
		async saveGoal(userId, id, verdict, input) {
			const row = byId(userId, id);
			if (!row) return null;
			row.verdict = verdict;
			const goal = goalSchema.parse({ ...input, id: randomUUID() });
			goals.set(userId, [...goalsOf(userId), goal]);
			return { row: structuredClone(row), goal };
		},
		async saveWording(userId, id, wording) {
			const row = byId(userId, id);
			if (row) row.wording = wording;
		},
	};
	return Object.assign(store, { goalsOf });
}
