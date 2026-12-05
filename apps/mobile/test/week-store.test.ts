import assert from "node:assert/strict";
import { test } from "node:test";
import { serializeWeekAnswers, weekAnswersStoreKey } from "../lib/week.ts";
import { createWeekStore, type KeyStore } from "../lib/week-store.ts";

// A stand-in for expo-secure-store: a Map, with each call able to wait or
// fail, so the order of reads and writes can be checked.
function fakeStore() {
	const items = new Map<string, string>();
	const calls: string[] = [];
	let gate: Promise<void> | null = null;
	let failNext = false;
	const store: KeyStore = {
		async getItemAsync(key) {
			calls.push(`get ${key}`);
			if (failNext) {
				failNext = false;
				throw new Error("locked");
			}
			return items.get(key) ?? null;
		},
		async setItemAsync(key, value) {
			calls.push(`set ${key}`);
			if (gate) await gate;
			if (failNext) {
				failNext = false;
				throw new Error("locked");
			}
			items.set(key, value);
		},
		async deleteItemAsync(key) {
			calls.push(`delete ${key}`);
			items.delete(key);
		},
	};
	return {
		store,
		items,
		calls,
		/** Holds every write until the returned function is called. */
		holdWrites() {
			let release = () => {};
			gate = new Promise((resolve) => {
				release = () => {
					gate = null;
					resolve();
				};
			});
			return release;
		},
		failNextCall() {
			failNext = true;
		},
	};
}

const USER = "user-1";
const KEY = weekAnswersStoreKey(USER);

test("week store: a write is read back for the same week only", async () => {
	const fake = fakeStore();
	const week = createWeekStore(fake.store);
	await week.write(USER, "2026-11-30", { a: "keep" });
	assert.equal(
		fake.items.get(KEY),
		serializeWeekAnswers("2026-11-30", { a: "keep" }),
	);
	assert.deepEqual(await week.read(USER, "2026-11-30"), { a: "keep" });
	assert.deepEqual(await week.read(USER, "2026-12-07"), {});
});

test("week store: nothing stored reads as no answers", async () => {
	const week = createWeekStore(fakeStore().store);
	assert.deepEqual(await week.read(USER, "2026-11-30"), {});
});

test("week store: a read waits for a write that started before it", async () => {
	const fake = fakeStore();
	const week = createWeekStore(fake.store);
	await week.write(USER, "2026-11-30", { a: "keep" });
	const release = fake.holdWrites();
	const writing = week.write(USER, "2026-11-30", { a: "keep", b: "drop" });
	const reading = week.read(USER, "2026-11-30");
	// Give the read every chance to run early: it must not.
	await new Promise((resolve) => setTimeout(resolve, 10));
	assert.deepEqual(fake.calls.slice(-1), [`set ${KEY}`]);
	release();
	await writing;
	assert.deepEqual(await reading, { a: "keep", b: "drop" });
});

test("week store: writes land in the order they were made", async () => {
	const fake = fakeStore();
	const week = createWeekStore(fake.store);
	const release = fake.holdWrites();
	const first = week.write(USER, "2026-11-30", { a: "keep" });
	const second = week.write(USER, "2026-11-30", { a: "adjust" });
	release();
	await Promise.all([first, second]);
	assert.deepEqual(await week.read(USER, "2026-11-30"), { a: "adjust" });
});

test("week store: errors are swallowed and the queue keeps going", async () => {
	const fake = fakeStore();
	const week = createWeekStore(fake.store);
	fake.failNextCall();
	await week.write(USER, "2026-11-30", { a: "keep" });
	assert.equal(fake.items.has(KEY), false);
	fake.failNextCall();
	assert.deepEqual(await week.read(USER, "2026-11-30"), {});
	await week.write(USER, "2026-11-30", { a: "drop" });
	assert.deepEqual(await week.read(USER, "2026-11-30"), { a: "drop" });
});

test("week store: clear removes the answers", async () => {
	const fake = fakeStore();
	const week = createWeekStore(fake.store);
	await week.write(USER, "2026-11-30", { a: "keep" });
	await week.clear(USER);
	assert.equal(fake.items.has(KEY), false);
	assert.deepEqual(await week.read(USER, "2026-11-30"), {});
});
