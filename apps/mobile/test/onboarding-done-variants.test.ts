import assert from "node:assert/strict";
import { test } from "node:test";
import type { NoticedHabit } from "@moosa/shared";
import {
	doneCopy,
	doneState,
	FULL_STAGE_DAYS,
} from "../lib/onboarding/done.ts";
import {
	confirmedHabits,
	habitAnswerLine,
} from "../lib/onboarding/purchases-flow.ts";

const review = (stage: "learning" | "early" | "full", daysCounted: number) => ({
	stage,
	learning: { daysCounted, daysNeeded: 7 },
});

test("early stage: ready, and sharper over the days left to day 28", () => {
	const state = doneState(review("early", 20), "early");
	assert.deepEqual(state, { kind: "ready", sharperInDays: 8 });
	const copy = doneCopy(state);
	assert.equal(copy.title, "Your first score is ready");
	assert.match(copy.why, /It gets sharper over the next 8 days\.$/);
	assert.equal(copy.primary, "See your score");
	assert.equal(
		doneCopy({ kind: "ready", sharperInDays: 1 }).why.endsWith(
			"It gets sharper over the next day.",
		),
		true,
	);
});

test("early without a review uses the imported days", () => {
	assert.deepEqual(doneState(null, "early", { importedDays: 25 }), {
		kind: "ready",
		sharperInDays: FULL_STAGE_DAYS - 25,
	});
});

test("full stage: ready, no sharper line", () => {
	const state = doneState(review("full", 60), "full");
	assert.deepEqual(state, { kind: "ready", sharperInDays: null });
	assert.equal(
		doneCopy(state).why,
		"Your history gave Moosa enough to score your days straight away.",
	);
});

test("learning with history counts the history days", () => {
	const state = doneState(review("learning", 4), "learning");
	assert.deepEqual(state, {
		kind: "learning",
		day: 5,
		total: 7,
		fraction: 5 / 7,
		fromHistory: true,
	});
	assert.match(doneCopy(state).why, /history already counts/);
	// No review: falls back to the imported summary's days.
	const fallback = doneState(null, "learning", { importedDays: 3 });
	assert.equal(fallback.kind === "learning" && fallback.day, 4);
});

test("bank still sending: the syncing state, unless a score is ready", () => {
	const state = doneState(review("learning", 0), null, { bankPending: true });
	assert.deepEqual(state, { kind: "syncing" });
	assert.equal(
		doneCopy(state).why,
		"Your bank is still sending your purchases. Your score appears on Today as soon as they're in.",
	);
	assert.equal(doneCopy(state).primary, "Go to today");
	assert.equal(
		doneState(review("full", 40), "full", { bankPending: true }).kind,
		"ready",
	);
});

test("no history: the learning period as before", () => {
	const state = doneState(review("learning", 0), null);
	assert.equal(state.kind === "learning" && state.fromHistory, false);
	assert.equal(
		doneCopy(state).why,
		"We'll learn you for about a week. Your first score unlocks after that.",
	);
	assert.equal(doneCopy({ kind: "learning-unknown" }).title, "You're all set");
});

test("only confirmed habits show on the last screen", () => {
	const h = (id: string, answer: NoticedHabit["answer"]): NoticedHabit => ({
		id,
		kind: "weekday",
		text: `habit ${id}`,
		evidence: "",
		answer,
	});
	assert.deepEqual(
		confirmedHabits([
			h("a", "yes"),
			h("b", "no"),
			h("c", null),
			h("d", "yes"),
		]).map((x) => x.id),
		["a", "d"],
	);
	assert.equal(habitAnswerLine(null), null);
	assert.match(habitAnswerLine("yes") ?? "", /keep this in mind/);
	assert.match(habitAnswerLine("no") ?? "", /leave this one out/);
});
