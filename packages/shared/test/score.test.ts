import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { dailyScoreSchema, scoreContributorSchema } from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

const fixture = {
	date: "2026-12-03",
	score: 64,
	contributors: [
		{
			points: -8,
			label: "Late-night delivery on a deadline night",
			transactionId: "00000000-0000-0000-0000-000000000003",
		},
		{
			points: 5,
			label: "Food spend on pace for weekly limit",
			transactionId: null,
		},
	],
	insight: "Deadline nights pull you toward delivery.",
};

test("dailyScoreSchema accepts the fixture", () => {
	assert.equal(ok(dailyScoreSchema, fixture), true);
});

test("dailyScoreSchema accepts an empty contributors array (neutral day)", () => {
	assert.equal(ok(dailyScoreSchema, { ...fixture, contributors: [] }), true);
});

test("dailyScoreSchema rejects scores outside 0-100 or non-integer", () => {
	assert.equal(ok(dailyScoreSchema, { ...fixture, score: 101 }), false);
	assert.equal(ok(dailyScoreSchema, { ...fixture, score: -1 }), false);
	assert.equal(ok(dailyScoreSchema, { ...fixture, score: 64.5 }), false);
});

test("scoreContributorSchema rejects non-integer points", () => {
	assert.equal(
		ok(scoreContributorSchema, { ...fixture.contributors[0], points: 2.5 }),
		false,
	);
});

test("scoreContributorSchema requires transactionId (nullable, not optional)", () => {
	const { transactionId: _, ...withoutId } = fixture.contributors[1];
	assert.equal(ok(scoreContributorSchema, withoutId), false);
});

test("dailyScoreSchema converts to JSON schema without throwing", () => {
	assert.doesNotThrow(() => z.toJSONSchema(dailyScoreSchema));
});
