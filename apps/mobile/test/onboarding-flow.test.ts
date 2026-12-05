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

test("the flow is goal, purchases, day, done, and ends on done", () => {
	assert.deepEqual(
		FLOW.map((s) => s.key),
		["goal", "purchases", "day", "done"],
	);
	assert.equal(FLOW.at(-1)?.key, "done");
	assert.equal(new Set(FLOW.map((s) => s.path)).size, FLOW.length);
	for (const s of FLOW) assert.ok(ONBOARDING_STEPS.includes(s.key));
});

test("progress counts only the questions: 1 of 3 on the goal", () => {
	assert.deepEqual(progress("goal"), { current: 1, total: 3 });
	assert.deepEqual(progress("purchases"), { current: 2, total: 3 });
	assert.deepEqual(progress("day"), { current: 3, total: 3 });
	assert.equal(progress("done"), null);
});

test("signed out: the goal words share the goal's number", () => {
	assert.deepEqual(signedOutProgress("goal_words"), { current: 1, total: 3 });
	assert.deepEqual(signedOutProgress("goal_words"), progress("goal"));
});

test("next and back follow the array", () => {
	assert.equal(nextStep("goal")?.key, "purchases");
	assert.equal(nextStep("purchases")?.key, "day");
	assert.equal(nextStep("day")?.key, "done");
	assert.equal(nextStep("done"), null);
	assert.equal(prevStep("goal"), null);
	assert.equal(prevStep("day")?.key, "purchases");
});

test("resume picks up at the saved step", () => {
	assert.equal(resumeStep(null, false).key, "goal");
	assert.equal(resumeStep(undefined, true).key, "goal");
	assert.equal(resumeStep("day", true).key, "day");
	assert.equal(resumeStep("done", true).key, "done");
});

test("resume maps the retired steps to their successors", () => {
	assert.equal(resumeStep("spending", true).key, "day");
	assert.equal(resumeStep("left_over", true).key, "done");
});

test("resume goes back to the goal when its cards are missing", () => {
	assert.equal(resumeStep("spending", false).key, "goal");
	assert.equal(resumeStep("left_over", false).key, "goal");
	assert.equal(resumeStep("done", false).key, "goal");
});
