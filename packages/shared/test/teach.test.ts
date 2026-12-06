import assert from "node:assert/strict";
import { test } from "node:test";
import { goalOf, goalOptionId, teachAnswerSchema } from "../src/index";

test("words alone parse without a category", () => {
	const r = teachAnswerSchema.safeParse({
		direction: "out",
		note: "x".repeat(250),
	});
	assert.equal(r.success, true);
});

test("281 characters of words fail", () => {
	assert.equal(
		teachAnswerSchema.safeParse({ direction: "out", note: "x".repeat(281) })
			.success,
		false,
	);
	assert.equal(
		teachAnswerSchema.safeParse({ direction: "out", note: "x".repeat(280) })
			.success,
		true,
	);
});

test("neither a category nor words fails", () => {
	for (const body of [
		{ direction: "out" },
		{ direction: "out", note: "   " },
		{ direction: "out", note: null },
	])
		assert.equal(teachAnswerSchema.safeParse(body).success, false);
	assert.equal(
		teachAnswerSchema.safeParse({ direction: "in", category: "gift" }).success,
		true,
	);
});

test("goal option ids round-trip", () => {
	assert.equal(goalOf(goalOptionId("abc")), "abc");
	assert.equal(goalOf("coffee"), null);
});
