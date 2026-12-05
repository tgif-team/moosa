import assert from "node:assert/strict";
import { test } from "node:test";
import { untilHidden, untilShown } from "../lib/loading.ts";

test("untilShown: the whole wait is left right at the start", () => {
	assert.equal(untilShown(1000, 1000, 400), 400);
});

test("untilShown: counts down while the wait runs", () => {
	assert.equal(untilShown(1000, 1250, 400), 150);
	assert.equal(untilShown(1000, 1399, 400), 1);
});

test("untilShown: 0 once the wait is over, never below", () => {
	assert.equal(untilShown(1000, 1400, 400), 0);
	assert.equal(untilShown(1000, 9000, 400), 0);
});

test("untilShown: no wait shows at once", () => {
	assert.equal(untilShown(1000, 1000, 0), 0);
	assert.equal(untilShown(1000, 1000, -50), 0);
});

test("untilShown: a clock that went backwards never waits longer than the wait", () => {
	assert.equal(untilShown(1000, 900, 400), 400);
});

test("untilHidden: never shown, nothing to hold", () => {
	assert.equal(untilHidden(null, 5000, 600), 0);
});

test("untilHidden: just shown, the whole hold is left", () => {
	assert.equal(untilHidden(1400, 1400, 600), 600);
});

test("untilHidden: counts down while the hold runs", () => {
	assert.equal(untilHidden(1400, 1500, 600), 500);
	assert.equal(untilHidden(1400, 1999, 600), 1);
});

test("untilHidden: 0 once held long enough, never below", () => {
	assert.equal(untilHidden(1400, 2000, 600), 0);
	assert.equal(untilHidden(1400, 9000, 600), 0);
});

test("untilHidden: a clock that went backwards never holds longer than the hold", () => {
	assert.equal(untilHidden(1400, 1300, 600), 600);
});

test("the two together: a fast load never shows, a slow one is held", () => {
	const wait = 400;
	const hold = 600;
	const start = 0;
	// Ready at 250 ms: still waiting, so it never showed and leaves at once.
	assert.ok(untilShown(start, 250, wait) > 0);
	assert.equal(untilHidden(null, 250, hold), 0);
	// Ready at 450 ms: shown at 400, held until 1000.
	const shownAt = start + untilShown(start, start, wait);
	assert.equal(shownAt, 400);
	assert.equal(untilHidden(shownAt, 450, hold), 550);
	// Ready at 1500 ms: shown long enough already.
	assert.equal(untilHidden(shownAt, 1500, hold), 0);
});
