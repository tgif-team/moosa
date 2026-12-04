import assert from "node:assert/strict";
import { test } from "node:test";
import {
	furthestStep,
	LEFT_OVER_OPTIONS,
	leftOverSchema,
	ONBOARDING_STEPS,
	onboardingStateSchema,
	onboardingUpdateSchema,
	TYPICAL_SPENDING_OPTIONS,
	typicalSpendingSchema,
} from "../src/index";

test("option lists and enums carry the same keys", () => {
	assert.deepEqual(
		TYPICAL_SPENDING_OPTIONS.map((o) => o.key),
		typicalSpendingSchema.options,
	);
	assert.deepEqual(
		LEFT_OVER_OPTIONS.map((o) => o.key),
		leftOverSchema.options,
	);
});

test("labels follow the voice rules: no middle dots", () => {
	for (const o of [...TYPICAL_SPENDING_OPTIONS, ...LEFT_OVER_OPTIONS])
		assert.ok(!o.label.includes("·"), o.label);
});

test("update accepts partial answers and null to clear", () => {
	assert.ok(onboardingUpdateSchema.safeParse({ step: "week" }).success);
	assert.ok(
		onboardingUpdateSchema.safeParse({ typicalSpending: "not_sure" }).success,
	);
	assert.ok(onboardingUpdateSchema.safeParse({ leftOver: null }).success);
	assert.ok(
		onboardingUpdateSchema.safeParse({
			typicalSpending: "150k_250k",
			leftOver: "a_bit_left",
			step: "left_over",
		}).success,
	);
});

test("update rejects empty bodies, unknown keys and values", () => {
	assert.ok(!onboardingUpdateSchema.safeParse({}).success);
	assert.ok(!onboardingUpdateSchema.safeParse({ income: "1m" }).success);
	assert.ok(
		!onboardingUpdateSchema.safeParse({ typicalSpending: "120000" }).success,
	);
	assert.ok(!onboardingUpdateSchema.safeParse({ step: "income" }).success);
	assert.ok(!onboardingUpdateSchema.safeParse(null).success);
});

test("furthestStep never goes backwards", () => {
	assert.equal(furthestStep("welcome", "goal"), "goal");
	assert.equal(furthestStep("left_over", "goal"), "left_over");
	assert.equal(furthestStep("week", "week"), "week");
	assert.equal(ONBOARDING_STEPS.at(-1), "done");
});

test("state schema matches a fresh user", () => {
	assert.ok(
		onboardingStateSchema.safeParse({
			step: "welcome",
			typicalSpending: null,
			leftOver: null,
			completed: false,
			completedAt: null,
			updatedAt: null,
			answered: { goal: false, week: false, spending: false, leftOver: false },
		}).success,
	);
});
