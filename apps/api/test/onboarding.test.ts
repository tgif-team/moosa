import assert from "node:assert/strict";
import { test } from "node:test";
import { onboardingStateSchema } from "@moosa/shared";
import {
	applyUpdate,
	completeError,
	completeValues,
	type OnboardingRow,
	toState,
} from "../src/lib/onboarding";

const NOW = new Date("2026-12-05T10:00:00.000Z");
const none = { goals: 0, hasActivities: false };
const row = (over: Partial<OnboardingRow> = {}): OnboardingRow => ({
	step: "spending",
	typicalSpending: null,
	leftOver: null,
	completedAt: null,
	updatedAt: new Date("2026-12-05T09:00:00.000Z"),
	...over,
});

test("a user without a row starts at welcome, nothing answered", () => {
	const s = toState(undefined, none);
	onboardingStateSchema.parse(s);
	assert.equal(s.step, "welcome");
	assert.equal(s.completed, false);
	assert.equal(s.updatedAt, null);
	assert.deepEqual(s.answered, {
		goal: false,
		week: false,
		spending: false,
		leftOver: false,
	});
});

test("answers from goals and activities count as answered", () => {
	const s = toState(row({ typicalSpending: "not_sure" }), {
		goals: 2,
		hasActivities: true,
	});
	onboardingStateSchema.parse(s);
	assert.deepEqual(s.answered, {
		goal: true,
		week: true,
		spending: true,
		leftOver: false,
	});
	assert.equal(s.typicalSpending, "not_sure");
});

test("a stored value outside the schema reads as unanswered", () => {
	const s = toState(row({ step: "income", typicalSpending: "lots" }), none);
	onboardingStateSchema.parse(s);
	assert.equal(s.step, "welcome");
	assert.equal(s.typicalSpending, null);
	assert.equal(s.answered.spending, false);
});

test("a completed user is at done", () => {
	const s = toState(row({ step: "week", completedAt: NOW }), none);
	assert.equal(s.completed, true);
	assert.equal(s.step, "done");
	assert.equal(s.completedAt, NOW.toISOString());
});

test("an update only touches the keys sent", () => {
	const set = applyUpdate(row(), { leftOver: "about_even" }, NOW);
	assert.deepEqual(set, {
		step: "spending",
		updatedAt: NOW,
		leftOver: "about_even",
	});
	assert.ok(!("typicalSpending" in set));
});

test("null clears an answer", () => {
	const set = applyUpdate(
		row({ typicalSpending: "50k_100k" }),
		{ typicalSpending: null },
		NOW,
	);
	assert.equal(set.typicalSpending, null);
});

test("step only moves forward", () => {
	assert.equal(applyUpdate(row(), { step: "goal" }, NOW).step, "spending");
	assert.equal(
		applyUpdate(row(), { step: "left_over" }, NOW).step,
		"left_over",
	);
	assert.equal(applyUpdate(undefined, { step: "week" }, NOW).step, "week");
	assert.equal(
		applyUpdate(undefined, { typicalSpending: "not_sure" }, NOW).step,
		"welcome",
	);
});

test("complete keeps the first completion time", () => {
	assert.deepEqual(completeValues(undefined, NOW), {
		step: "done",
		completedAt: NOW,
		updatedAt: NOW,
	});
	const first = new Date("2026-12-01T08:00:00.000Z");
	assert.equal(
		completeValues(row({ completedAt: first }), NOW).completedAt,
		first,
	);
});

test("complete needs at least one goal", () => {
	assert.ok(completeError(none));
	assert.equal(completeError({ goals: 1, hasActivities: false }), null);
});
