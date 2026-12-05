import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContributorKey } from "@moosa/shared";
import {
	breakdownCopy,
	breakdownTags,
	pullLine,
	weightLine,
} from "../lib/today-copy.ts";

const KEYS: ContributorKey[] = [
	"goals",
	"spending_rhythm",
	"conscious_choices",
	"day_fit",
];

// Words the voice rules keep out of Today (docs/DESIGN.md, #110).
const BANNED = /\b(should|fail\w*|bad|overspent|warning)\b|[·•]/i;

function allLines(): string[] {
	return [
		...Object.values(breakdownTags),
		...Object.values(breakdownCopy),
		...KEYS.flatMap((k) => [pullLine(k, "down"), pullLine(k, "up")]),
		weightLine(0.4),
	];
}

test("today copy: every contributor has a line both ways", () => {
	assert.equal(pullLine("goals", "down"), "Goals pulled it down most");
	assert.equal(pullLine("goals", "up"), "Goals carried it");
	assert.equal(pullLine("day_fit", "down"), "Day fit pulled it down most");
	for (const k of KEYS) {
		assert.ok(pullLine(k, "down").length > 0);
		assert.ok(pullLine(k, "up").length > 0);
	}
});

test("today copy: the weight line is a whole percent", () => {
	assert.equal(weightLine(0.4), "Counts for 40% of the score");
	assert.equal(weightLine(0.2667), "Counts for 27% of the score");
});

test("today copy: no verdict words and no dot bullets", () => {
	for (const line of allLines()) assert.doesNotMatch(line, BANNED, line);
});
