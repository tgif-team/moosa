// #185: a canteen purchase is not a delivery purchase.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal, Transaction } from "@moosa/shared";
import {
	GOAL_MATCH_TASK,
	type GoalDecisions,
	goalMatchesFor,
	isCandidate,
} from "../../src/lib/review/goal-ai";
import { goalPhrases } from "../../src/lib/score/match";

let n = 0;
const tx = (
	merchantName: string,
	category: string | null,
	merchantRaw = merchantName.toUpperCase(),
): Transaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	money: { amount: "1800", currency: "HUF" },
	merchantRaw,
	merchantName,
	category,
	occurredAt: "2026-12-03T12:00:00Z",
	source: "seed",
});

const delivery: Goal = {
	id: "00000000-0000-4000-9000-0000000000d1",
	type: "limit",
	originalWords: "spend less on food delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const eatingOut: Goal = {
	id: "00000000-0000-4000-9000-0000000000e1",
	type: "limit",
	originalWords: "eat out less",
	subject: "eating out",
	cap: { amount: "20000", currency: "HUF" },
	period: "week",
};

test("a canteen purchase is not an AI candidate for a delivery goal", () => {
	const phrases = goalPhrases([delivery]);
	assert.equal(
		isCandidate(tx("University canteen", "canteen"), delivery, phrases),
		false,
	);
	assert.equal(
		isCandidate(
			tx("University canteen", "canteen", "CORVINUS MENZA"),
			delivery,
			phrases,
		),
		false,
	);
});

test("a canteen purchase is still a candidate for an eating-out goal", () => {
	const phrases = goalPhrases([eatingOut]);
	assert.equal(
		isCandidate(tx("University canteen", "canteen"), eatingOut, phrases),
		true,
	);
});

test("a stored 'canteen counts toward delivery' decision no longer applies", () => {
	const canteen = tx("University canteen", "canteen", "CORVINUS MENZA");
	const wolt = tx("Wolt", "delivery");
	const decisions: GoalDecisions = new Map([
		[canteen.id, new Map([[delivery.id, { counts: true, side: null }]])],
		[wolt.id, new Map([[delivery.id, { counts: true, side: null }]])],
	]);
	const out = goalMatchesFor([canteen, wolt], [delivery], decisions);
	assert.deepEqual(out?.[canteen.id], []);
	assert.deepEqual(out?.[wolt.id], [delivery.id]);
});

test("the goal-matching task says a canteen is not delivery", () => {
	assert.match(GOAL_MATCH_TASK, /canteen/);
});
