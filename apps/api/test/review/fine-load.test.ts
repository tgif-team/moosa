// Fine patterns that cannot or do not apply, through `scoreInputFor` (#190).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FinePattern } from "../../src/lib/review/fine";
import {
	buildWindow,
	type RawWindow,
	scoreInputFor,
} from "../../src/lib/review/load";

const D = "2026-11-30";
const PURCHASE = "00000000-0000-4000-8000-000000000001";
const raw = (finePatterns?: FinePattern[]): RawWindow => ({
	transactions: [
		{
			id: PURCHASE,
			amount: "5000",
			currency: "HUF",
			merchantRaw: "WOLT",
			merchantName: "Wolt",
			category: "delivery",
			occurredAt: new Date(`${D}T20:00:00Z`),
			source: "seed",
			locationType: null,
		},
	],
	events: [
		{
			id: "00000000-0000-4000-8000-000000000002",
			kind: "deadline",
			title: "Essay due",
			startsAt: new Date("2026-12-01T10:00:00Z"),
			endsAt: new Date("2026-12-01T11:00:00Z"),
		},
	],
	workouts: [],
	goals: [],
	reflections: [],
	finePatterns,
});
const inputFor = (fine?: FinePattern[]) =>
	scoreInputFor(buildWindow(raw(fine), D, D), D);

const FINE: FinePattern = {
	key: "deadline:delivery",
	category: "delivery",
	situation: {
		kind: "deadline",
		weekday: null,
		timeOfDay: null,
		label: "days before a deadline",
	},
};
const MALFORMED = {
	key: "a:broken",
	category: "delivery",
	situation: undefined,
} as unknown as FinePattern;

test("a malformed fine pattern changes nothing and does not stop a good one", () => {
	assert.deepEqual(inputFor([MALFORMED]), inputFor());
	assert.equal(
		inputFor([MALFORMED, FINE]).purchaseContext?.[PURCHASE],
		"treat",
	);
});

test("fine patterns that cover no purchase leave the input as it was", () => {
	assert.deepEqual(
		inputFor([{ ...FINE, key: "deadline:taxi", category: "taxi" }]),
		inputFor(),
	);
});
