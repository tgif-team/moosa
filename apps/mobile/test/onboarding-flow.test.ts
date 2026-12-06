import assert from "node:assert/strict";
import { test } from "node:test";
import { ONBOARDING_STEPS } from "@moosa/shared";
import {
	FLOW,
	nextStep,
	prevStep,
	progress,
	resumeStep,
	savedStep,
} from "../lib/onboarding/flow.ts";

test("the flow is goal, activities, purchases, balance, day, location, done, and ends on done", () => {
	assert.deepEqual(
		FLOW.map((s) => s.key),
		["goal", "activities", "purchases", "balance", "day", "location", "done"],
	);
	assert.equal(FLOW.at(-1)?.key, "done");
	assert.equal(new Set(FLOW.map((s) => s.path)).size, FLOW.length);
	for (const s of FLOW) assert.ok(ONBOARDING_STEPS.includes(s.key));
});

test("progress counts only the questions: 1 of 6 on the goal", () => {
	assert.deepEqual(progress("goal"), { current: 1, total: 6 });
	assert.deepEqual(progress("activities"), { current: 2, total: 6 });
	assert.deepEqual(progress("purchases"), { current: 3, total: 6 });
	assert.deepEqual(progress("balance"), { current: 4, total: 6 });
	assert.deepEqual(progress("day"), { current: 5, total: 6 });
	assert.deepEqual(progress("location"), { current: 6, total: 6 });
	assert.equal(progress("done"), null);
});

test("next and back follow the array", () => {
	assert.equal(nextStep("goal")?.key, "activities");
	assert.equal(nextStep("activities")?.key, "purchases");
	assert.equal(nextStep("purchases")?.key, "balance");
	assert.equal(nextStep("balance")?.key, "day");
	assert.equal(nextStep("day")?.key, "location");
	assert.equal(nextStep("location")?.key, "done");
	assert.equal(nextStep("done"), null);
	assert.equal(prevStep("goal"), null);
	assert.equal(prevStep("activities")?.key, "goal");
	assert.equal(prevStep("purchases")?.key, "activities");
	assert.equal(prevStep("balance")?.key, "purchases");
	assert.equal(prevStep("day")?.key, "balance");
	assert.equal(prevStep("location")?.key, "day");
	assert.equal(prevStep("done")?.key, "location");
});

test("resume picks up at the saved step", () => {
	assert.equal(resumeStep(null, false).key, "goal");
	assert.equal(resumeStep(undefined, true).key, "goal");
	assert.equal(resumeStep("day", true).key, "day");
	assert.equal(resumeStep("done", true).key, "done");
	assert.equal(resumeStep("location", true).key, "location");
	assert.equal(resumeStep("location", false).key, "goal");
	assert.equal(resumeStep("activities", true).key, "activities");
	assert.equal(resumeStep("activities", false).key, "goal");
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

test("location is saved as day, activities as goal, balance as purchases; every other step is unchanged", () => {
	assert.equal(savedStep("location"), "day");
	assert.equal(savedStep("activities"), "goal");
	assert.equal(savedStep("balance"), "purchases");
	for (const s of ONBOARDING_STEPS)
		if (s !== "location" && s !== "activities" && s !== "balance")
			assert.equal(savedStep(s), s);
});
