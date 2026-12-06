/**
 * What the model wrote about the user's days (#268), kept per set of facts
 * (`day_writings`): a past day's conclusion, the insight cards, cost lines.
 * The same facts always read the same words, and the model is asked once
 * per change of facts. Nothing here decides anything: facts come from the
 * rules, the model only words them.
 */

import { createHash } from "node:crypto";
import { and, dayWritings, db, eq } from "@moosa/db";

/** A stable hash of the facts given to the model (key order does not matter). */
export function factsHash(facts: unknown): string {
	const stable = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(stable);
		if (v && typeof v === "object")
			return Object.fromEntries(
				Object.entries(v as Record<string, unknown>)
					.filter(([, x]) => x !== undefined)
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([k, x]) => [k, stable(x)]),
			);
		return v;
	};
	return createHash("sha256")
		.update(JSON.stringify(stable(facts)))
		.digest("hex")
		.slice(0, 32);
}

export type WritingStore = {
	get: (
		userId: string,
		key: string,
	) => Promise<{ factsHash: string; payload: unknown } | null>;
	put: (
		userId: string,
		key: string,
		hash: string,
		payload: unknown,
	) => Promise<void>;
};

export const dbWritings: WritingStore = {
	async get(userId, key) {
		const row = await db.query.dayWritings.findFirst({
			where: and(eq(dayWritings.userId, userId), eq(dayWritings.key, key)),
		});
		return row ? { factsHash: row.factsHash, payload: row.payload } : null;
	},
	async put(userId, key, hash, payload) {
		await db
			.insert(dayWritings)
			.values({ userId, key, factsHash: hash, payload })
			.onConflictDoUpdate({
				target: [dayWritings.userId, dayWritings.key],
				set: { factsHash: hash, payload, writtenAt: new Date() },
			});
	},
};

/**
 * The writing for `facts` under `key`: the kept one when the facts are the
 * same, else a fresh one from `write`. `write` returning null (no model, a
 * timeout) is not kept, so the next load asks again; the caller shows its
 * rule-written words meanwhile.
 */
export async function writtenFor<T>(
	store: WritingStore,
	userId: string,
	key: string,
	facts: unknown,
	write: () => Promise<T | null>,
): Promise<T | null> {
	const hash = factsHash(facts);
	const kept = await store.get(userId, key).catch(() => null);
	if (kept && kept.factsHash === hash) return kept.payload as T;
	const fresh = await write();
	if (fresh !== null)
		await store.put(userId, key, hash, fresh).catch(() => {
			console.warn("[days] writing not kept");
		});
	return fresh;
}
