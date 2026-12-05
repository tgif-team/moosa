import assert from "node:assert/strict";
import { test } from "node:test";
import { nudgeOnOpen, OPEN_COOLDOWN_MS } from "../../src/lib/moosa/open";

const MIN = 60_000;
const t = Date.parse("2026-12-05T10:00:00Z");

test("the first app open starts a check", () => {
	const calls: string[] = [];
	const run = (id: string) => calls.push(id);
	assert.equal(nudgeOnOpen("open-first", t, run), true);
	assert.deepEqual(calls, ["open-first"]);
});

test("a second open within the cooldown starts nothing", () => {
	const calls: string[] = [];
	const run = (id: string) => calls.push(id);
	nudgeOnOpen("open-cooldown", t, run);
	assert.equal(nudgeOnOpen("open-cooldown", t + 29 * MIN, run), false);
	assert.deepEqual(calls, ["open-cooldown"]);
});

test("an open after the cooldown starts a check again", () => {
	const calls: string[] = [];
	const run = (id: string) => calls.push(id);
	nudgeOnOpen("open-after", t, run);
	assert.equal(nudgeOnOpen("open-after", t + OPEN_COOLDOWN_MS, run), true);
	assert.equal(calls.length, 2);
});

test("users are independent", () => {
	const run = () => {};
	nudgeOnOpen("open-indep-a", t, run);
	assert.equal(nudgeOnOpen("open-indep-b", t + MIN, run), true);
});

test("the time is set before run, so a nested open sees the cooldown", () => {
	const seen: boolean[] = [];
	const run = (id: string) => seen.push(nudgeOnOpen(id, t, run));
	assert.equal(nudgeOnOpen("open-nested", t, run), true);
	assert.deepEqual(seen, [false]);
});
