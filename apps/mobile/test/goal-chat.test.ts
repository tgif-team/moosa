import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateGoal } from "@moosa/shared";
import { canAdd, doneLine, draftReply, GREETING } from "../lib/goal-chat";

const limit: CreateGoal = {
	type: "limit",
	subject: "delivery",
	cap: { amount: "20000", period: "month" },
	originalWords: "less delivery",
} as CreateGoal;

test("goal chat: Moosa opens by asking what to change", () => {
	assert.equal(
		GREETING,
		"What would you like to change? You could add a goal, or tell me what isn't working with one you have.",
	);
});

test("goal chat: a follow-up question becomes Moosa's reply, with no cards", () => {
	assert.deepEqual(draftReply({ followUp: "How much a month?" }), {
		text: "How much a month?",
		suggestions: [],
	});
});

test("goal chat: one drafted goal is offered as one card", () => {
	const reply = draftReply({ goals: [limit] });
	assert.equal(
		reply.text,
		"Here's a goal from what you said. You could add it, or use it instead of one you have.",
	);
	assert.deepEqual(reply.suggestions, [limit]);
});

test("goal chat: several drafted goals are counted, at most three", () => {
	const reply = draftReply({ goals: [limit, limit, limit, limit] });
	assert.equal(
		reply.text,
		"Here are 3 goals from what you said. You could add one, or use it instead of one you have.",
	);
	assert.equal(reply.suggestions.length, 3);
});

test("goal chat: a goal can be added only while there are fewer than three", () => {
	assert.equal(canAdd(0), true);
	assert.equal(canAdd(2), true);
	assert.equal(canAdd(3), false);
});

test("goal chat: Moosa confirms an added or swapped goal", () => {
	assert.equal(
		doneLine("Up to 20 000 Ft"),
		"Done. “Up to 20 000 Ft” is one of your goals now.",
	);
	assert.equal(
		doneLine("Up to 20 000 Ft", "Save 100 000 Ft"),
		"Done. “Up to 20 000 Ft” replaces “Save 100 000 Ft”.",
	);
});
