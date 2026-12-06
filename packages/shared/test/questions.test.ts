import assert from "node:assert/strict";
import { test } from "node:test";
import { moneyQuestionSchema, questionAnswerSchema } from "../src/index";

test("only accept, fine and later are answers", () => {
	assert.equal(
		questionAnswerSchema.safeParse({ answer: "maybe" }).success,
		false,
	);
	assert.equal(
		questionAnswerSchema.safeParse({ answer: "later" }).success,
		true,
	);
	assert.equal(
		questionAnswerSchema.safeParse({ answer: "fine", extra: 1 }).success,
		false,
	);
});

test("a question without an offer parses", () => {
	const r = moneyQuestionSchema.safeParse({
		id: "group:ai-tools|2026-12",
		title: "AI tools",
		names: ["Claude (Anthropic)", "ChatGPT"],
		count: 3,
		total: { amount: "21000", currency: "HUF" },
		question: "Using them for yourself or building something?",
		offer: null,
		offerLabel: null,
	});
	assert.equal(r.success, true);
});
