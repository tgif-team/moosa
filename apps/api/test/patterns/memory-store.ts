import { randomUUID } from "node:crypto";
import {
	type PatternStore,
	type StoredPattern,
	toStoredData,
} from "../../src/lib/patterns/store";

/** The database store's rules without a database. */
export function memoryStore() {
	const users = new Map<string, Map<string, StoredPattern>>();
	const runs = new Map<string, { fingerprint: string; learning: boolean }>();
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
				row.data = { ...row.data, evidence: [] };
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
		async saveWording(userId, id, wording) {
			const row = byId(userId, id);
			if (row) row.wording = wording;
		},
	};
	return store;
}
