import assert from "node:assert/strict";
import { test } from "node:test";
import { type RevealMoment, revealDue, revealStoreKey } from "../lib/reveal.ts";

const morning: RevealMoment = {
	selection: "Yesterday",
	date: "2026-12-04",
	revealed: "2026-12-03",
	inFront: true,
};

test("revealDue: a new reviewed day on the Yesterday view counts up", () => {
	assert.equal(revealDue(morning), true);
	assert.equal(revealDue({ ...morning, revealed: null }), true);
});

test("revealDue: a day already revealed does not play again", () => {
	assert.equal(revealDue({ ...morning, revealed: "2026-12-04" }), false);
});

test("revealDue: nothing is decided before the phone has been asked", () => {
	assert.equal(revealDue({ ...morning, revealed: undefined }), false);
});

test("revealDue: the Today view and an older day never count up", () => {
	assert.equal(revealDue({ ...morning, selection: "Today" }), false);
	assert.equal(revealDue({ ...morning, selection: "2026-12-01" }), false);
});

test("revealDue: it waits until Today is the screen in front", () => {
	assert.equal(revealDue({ ...morning, inFront: false }), false);
});

test("revealStoreKey is one key per user", () => {
	assert.equal(revealStoreKey("u1"), "score-reveal.u1");
	assert.notEqual(revealStoreKey("u1"), revealStoreKey("u2"));
});
