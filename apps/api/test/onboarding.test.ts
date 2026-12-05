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
const card = {
	type: "limit" as const,
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week" as const,
};
const row = (over: Partial<OnboardingRow> = {}): OnboardingRow => ({
	step: "spending",
	typicalSpending: null,
	leftOver: null,
	draft: null,
	completedAt: null,
	updatedAt: new Date("2026-12-05T09:00:00.000Z"),
	...over,
});

test("a user without a row has not started, nothing answered", () => {
	const s = toState(undefined, none);
	onboardingStateSchema.parse(s);
	assert.equal(s.step, null);
	assert.equal(s.completed, false);
	assert.equal(s.updatedAt, null);
	assert.equal(s.draft, null);
	assert.deepEqual(s.answered, {
		goal: false,
		activities: false,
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
		activities: true,
		spending: true,
		leftOver: false,
	});
});

test("confirmed goal cards in the draft count as a goal answer", () => {
	const s = toState(row({ draft: { goalCards: [card] } }), none);
	onboardingStateSchema.parse(s);
	assert.equal(s.answered.goal, true);
	assert.deepEqual(s.draft, { goalChips: [], goalText: "", goalCards: [card] });
});

test("stored values outside the schema read as unanswered", () => {
	const s = toState(
		row({ step: "income", typicalSpending: "lots", draft: { goalCards: 3 } }),
		none,
	);
	onboardingStateSchema.parse(s);
	assert.equal(s.step, null);
	assert.equal(s.typicalSpending, null);
	assert.equal(s.draft, null);
	assert.equal(s.answered.spending, false);
});

test("a completed user is at done", () => {
	const s = toState(row({ step: "day", completedAt: NOW }), none);
	assert.equal(s.completed, true);
	assert.equal(s.step, "done");
	assert.equal(s.completedAt, NOW.toISOString());
});

test("an update only touches the keys sent", () => {
	const set = applyUpdate({ leftOver: "about_even" }, NOW);
	assert.deepEqual(set, { updatedAt: NOW, leftOver: "about_even" });
	assert.deepEqual(applyUpdate({ step: "purchases" }, NOW), {
		updatedAt: NOW,
		step: "purchases",
	});
});

test("null clears an answer or the draft", () => {
	assert.equal(
		applyUpdate({ typicalSpending: null }, NOW).typicalSpending,
		null,
	);
	assert.equal(applyUpdate({ draft: null }, NOW).draft, null);
});

test("complete keeps the first completion time and clears the draft", () => {
	assert.deepEqual(completeValues(undefined, NOW), {
		step: "done",
		draft: null,
		completedAt: NOW,
		updatedAt: NOW,
	});
	const first = new Date("2026-12-01T08:00:00.000Z");
	assert.equal(
		completeValues(row({ completedAt: first }), NOW).completedAt,
		first,
	);
});

test("complete needs at least one saved goal", () => {
	assert.ok(completeError(none));
	assert.equal(completeError({ goals: 1, hasActivities: false }), null);
});
