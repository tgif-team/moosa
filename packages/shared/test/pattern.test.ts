import assert from "node:assert/strict";
import { test } from "node:test";
import { patternSchema } from "../src/index";

const pattern = {
	id: "00000000-0000-4000-8000-000000000001",
	situation: {
		kind: "long_weekday",
		weekday: "tue",
		timeOfDay: null,
		label: "long Tuesdays",
	},
	category: "fast_food",
	matched: 3,
	of: 4,
	typicalTime: "17:20",
	usualCost: { amount: "3900", currency: "HUF" },
	weeklyCost: { amount: "1950", currency: "HUF" },
	evidence: [],
	sentence: "3 of your last 4 long Tuesdays included fast food.",
	verdict: "none",
	coveredByGoalId: null,
};

test("a pattern carries its occasions, oldest first (#204)", () => {
	const occasions = [
		{ date: "2026-11-10", happened: true },
		{ date: "2026-11-17", happened: false },
		{ date: "2026-11-24", happened: true },
		{ date: "2026-12-01", happened: true },
	];
	const parsed = patternSchema.parse({ ...pattern, occasions });
	assert.deepEqual(parsed.occasions, occasions);
});

test("an older server's pattern, with no occasions, still parses", () => {
	const parsed = patternSchema.parse(pattern);
	assert.equal(parsed.occasions, undefined);
});

test("an occasion needs a real date and a yes or no", () => {
	for (const bad of [
		{ date: "Tue 17 Nov", happened: false },
		{ date: "2026-11-17" },
		{ date: "2026-11-17", happened: "no" },
	])
		assert.equal(
			patternSchema.safeParse({ ...pattern, occasions: [bad] }).success,
			false,
			JSON.stringify(bad),
		);
});
