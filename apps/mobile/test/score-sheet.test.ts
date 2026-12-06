import assert from "node:assert/strict";
import { test } from "node:test";
import {
	askLine,
	lateLine,
	satOut,
	sheetParts,
	sheetTitle,
	weightWords,
} from "../lib/score-sheet";

const c = (
	key: "goals" | "spending_rhythm" | "conscious_choices" | "day_fit",
	value: number | null,
	weight: number,
) => ({ key, value, weight, reason: "r", transactionIds: [] });

test("the slices fill the bar to the score, the biggest mover first", () => {
	const parts = sheetParts(
		[
			c("goals", 62, 0.35),
			c("spending_rhythm", 70, 0.3),
			c("conscious_choices", 20, 0.35),
			c("day_fit", null, 0),
		],
		54,
	);
	assert.deepEqual(
		parts.map((p) => p.key),
		["conscious_choices", "spending_rhythm", "goals"],
	);
	const sum = parts.reduce((s, p) => s + p.share, 0);
	assert.ok(Math.abs(sum - 0.54) < 1e-9);
});

test("a part that sat out is a sentence, never a bare 'not counted'", () => {
	const lines = satOut([c("day_fit", null, 0), c("goals", 50, 1)]);
	assert.equal(lines.length, 1);
	assert.match(lines[0], /^Day fit counts only on .+\.$/);
	assert.doesNotMatch(lines.join(" "), /not counted|·/);
});

test("titles and the question to Moosa read naturally", () => {
	assert.equal(sheetTitle("Yesterday"), "How yesterday scored");
	assert.equal(sheetTitle("Today"), "How today is going");
	assert.equal(sheetTitle("Wed 2 Dec"), "How Wed 2 Dec scored");
	assert.equal(weightWords(0.347), "counts 35%");
	assert.equal(
		askLine("Yesterday", 54),
		"Why did yesterday score 54, and what could I do differently?",
	);
});

test("late answers keep the day's score, said once", () => {
	assert.equal(lateLine({}), null);
	assert.equal(
		lateLine({ lateAnswers: 1 }),
		"1 answer came later, so this day's score stays as it was.",
	);
	assert.equal(
		lateLine({ lateAnswers: [{}, {}] }),
		"2 answers came later, so this day's score stays as it was.",
	);
});
