import assert from "node:assert/strict";
import { test } from "node:test";
import { ONBOARDING_STEPS } from "@moosa/shared";
import {
	FLOW,
	nextStep,
	prevStep,
	progress,
	resumeStep,
	signedOutProgress,
} from "../lib/onboarding/flow.ts";

test("the flow uses every shared step key once and ends on done", () => {
	assert.deepEqual(
		[...FLOW.map((s) => s.key)].sort(),
		[...ONBOARDING_STEPS].sort(),
	);
	assert.equal(FLOW.at(-1)?.key, "done");
	assert.equal(new Set(FLOW.map((s) => s.path)).size, FLOW.length);
});

test("purchases come before typical spending, so it can be pre-filled", () => {
	const at = (k: string) => FLOW.findIndex((s) => s.key === k);
	assert.ok(at("purchases") < at("spending"));
});

test("the balance comes right after the bank (#270)", () => {
	const at = (k: string) => FLOW.findIndex((s) => s.key === k);
	assert.equal(at("balance"), at("purchases") + 1);
});

test("only the goal is required", () => {
	assert.deepEqual(
		FLOW.filter((s) => !s.skippable).map((s) => s.key),
		["goal", "done"],
	);
});

test("progress starts part-filled: the welcome counts as step 1", () => {
	assert.deepEqual(progress("goal"), { current: 2, total: 7 });
	assert.deepEqual(progress("left_over"), { current: 7, total: 7 });
	assert.equal(progress("done"), null);
});

test("signed out: welcome is 1, the goal words share the goal's number", () => {
	assert.deepEqual(signedOutProgress("welcome"), { current: 1, total: 7 });
	assert.deepEqual(signedOutProgress("goal_words"), { current: 2, total: 7 });
	assert.deepEqual(signedOutProgress("goal_words"), progress("goal"));
	assert.deepEqual(progress("purchases"), { current: 3, total: 7 });
});

test("next and back follow the array", () => {
	assert.equal(nextStep("goal")?.key, "purchases");
	assert.equal(nextStep("left_over")?.key, "done");
	assert.equal(nextStep("done"), null);
	assert.equal(prevStep("goal"), null);
	assert.equal(prevStep("spending")?.key, "balance");
	assert.equal(prevStep("balance")?.key, "purchases");
});

test("resume picks up at the saved step", () => {
	assert.equal(resumeStep(null, false).key, "goal");
	assert.equal(resumeStep(undefined, true).key, "goal");
	assert.equal(resumeStep("day", true).key, "day");
	assert.equal(resumeStep("done", true).key, "done");
});

test("resume goes back to the goal when its cards are missing", () => {
	assert.equal(resumeStep("spending", false).key, "goal");
	assert.equal(resumeStep("done", false).key, "goal");
});
