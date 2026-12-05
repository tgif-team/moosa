import assert from "node:assert/strict";
import { test } from "node:test";
import {
	LEFT_OVER_OPTIONS,
	leftOverSchema,
	ONBOARDING_STEPS,
	onboardingDraftSchema,
	onboardingStateSchema,
	onboardingUpdateSchema,
	TYPICAL_SPENDING_OPTIONS,
	typicalSpendingSchema,
} from "../src/index";

const card = {
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};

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
	assert.ok(onboardingUpdateSchema.safeParse({ step: "purchases" }).success);
	assert.ok(
		onboardingUpdateSchema.safeParse({ typicalSpending: "not_sure" }).success,
	);
	assert.ok(onboardingUpdateSchema.safeParse({ leftOver: null }).success);
	assert.ok(onboardingUpdateSchema.safeParse({ draft: null }).success);
	assert.ok(
		onboardingUpdateSchema.safeParse({
			typicalSpending: "150k_250k",
			leftOver: "a_bit_left",
			step: "left_over",
			draft: { goalChips: ["Save for something"], goalCards: [card] },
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

test("draft fills defaults and caps goal cards at three", () => {
	assert.deepEqual(onboardingDraftSchema.parse({}), {
		goalChips: [],
		goalText: "",
		goalCards: [],
	});
	assert.ok(
		!onboardingDraftSchema.safeParse({ goalCards: [card, card, card, card] })
			.success,
	);
	assert.ok(
		!onboardingDraftSchema.safeParse({ goalCards: [{ ...card, cap: 5 }] })
			.success,
	);
	assert.ok(!onboardingDraftSchema.safeParse({ extra: true }).success);
});

test("step keys end with done", () => {
	assert.equal(ONBOARDING_STEPS.at(-1), "done");
});

test("state schema matches a fresh user", () => {
	assert.ok(
		onboardingStateSchema.safeParse({
			step: null,
			typicalSpending: null,
			leftOver: null,
			completed: false,
			completedAt: null,
			updatedAt: null,
			draft: null,
			answered: {
				goal: false,
				activities: false,
				spending: false,
				leftOver: false,
			},
		}).success,
	);
});
