import assert from "node:assert/strict";
import { test } from "node:test";
import { trackRows } from "../lib/timeline-grow";

test("first render knows every row and grows none", () => {
	const t = trackRows(null, ["a", "b"], true);
	assert.deepEqual([...t.known].sort(), ["a", "b"]);
	assert.equal(t.grown.size, 0);
});

test("rows that arrive before the screen settles do not grow", () => {
	const t = trackRows(trackRows(null, ["a"], false), ["a", "b"], false);
	assert.deepEqual([...t.known].sort(), ["a", "b"]);
	assert.equal(t.grown.size, 0);
});

test("a new row after settling grows, and stays grown", () => {
	const once = trackRows(trackRows(null, ["a"], false), ["a", "b"], true);
	assert.deepEqual([...once.grown], ["b"]);
	const again = trackRows(once, ["a", "b"], true);
	assert.deepEqual([...again.grown], ["b"]);
});

test("known ids never grow", () => {
	const t = trackRows(trackRows(null, ["a", "b"], false), ["a", "b"], true);
	assert.equal(t.grown.size, 0);
});
