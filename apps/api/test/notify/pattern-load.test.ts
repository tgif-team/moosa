import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPatternDay } from "../../src/lib/notify/pattern-load";
import { emptyRaw, found, purchasesOf } from "../patterns/fixtures";
import { memoryStore } from "../patterns/memory-store";

test("patterns come with today's data; fine ones are left out", async () => {
	const stored = found();
	const store = memoryStore();
	const now = new Date("2026-12-08T11:00:00Z");
	const raw = emptyRaw();
	await store.saveRun("a", "old", { patterns: [stored], learning: false }, now);
	// Detection finds nothing in an empty window, so keep the stored run.
	const deps = {
		store: { ...store, saveRun: async () => {} },
		loadRaw: async () => raw,
		purchases: async () => purchasesOf([stored]),
	};
	const first = await loadPatternDay("a", now, deps);
	assert.equal(first.data, raw);
	assert.equal(first.patterns.length, 1);
	await store.setVerdict("a", first.patterns[0]?.id as string, "fine");
	assert.equal((await loadPatternDay("a", now, deps)).patterns.length, 0);
});
