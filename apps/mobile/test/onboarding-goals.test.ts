import assert from "node:assert/strict";
import { test } from "node:test";
import { type CreateGoal, createGoalSchema } from "@moosa/shared";
import {
	addMonths,
	amountDigits,
	cardErrors,
	chipGoals,
	cleanCard,
	GOAL_CHIPS,
	groupDigits,
	isoToday,
	knownChips,
	monthEnd,
	pickChip,
	wholeAmount,
} from "../lib/onboarding/goals.ts";

const TODAY = "2026-12-05";

test("four positive chips, no middle dots", () => {
	assert.deepEqual(
		[...GOAL_CHIPS],
		[
			"Money left at month end",
			"Save for something",
			"Fewer buys I regret",
			"See where it goes",
		],
	);
	for (const c of GOAL_CHIPS) assert.ok(!c.includes("·"));
});

test("chips are multi-select: a pick toggles in or out, in chip order", () => {
	assert.deepEqual(pickChip([], "Save for something"), ["Save for something"]);
	assert.deepEqual(
		pickChip(["Save for something"], "Money left at month end"),
		["Money left at month end", "Save for something"],
	);
	assert.deepEqual(
		pickChip(["Save for something", "See where it goes"], "Save for something"),
		["See where it goes"],
	);
	assert.deepEqual(pickChip(["See where it goes"], "See where it goes"), []);
});

test("stored chips that are gone are dropped, the rest kept once in order", () => {
	assert.deepEqual(knownChips(["Something else", "Pay something off"]), []);
	assert.deepEqual(
		knownChips([
			"See where it goes",
			"Pay something off",
			"Save for something",
			"See where it goes",
		]),
		["Save for something", "See where it goes"],
	);
	assert.deepEqual(knownChips([7, null]), []);
});

test("month end is the last day of the month, or next month's on the last day", () => {
	assert.equal(monthEnd("2026-12-05"), "2026-12-31");
	assert.equal(monthEnd("2026-02-10"), "2026-02-28");
	assert.equal(monthEnd("2026-11-30"), "2026-12-31");
	assert.equal(monthEnd("2026-12-31"), "2027-01-31");
});

test("each chip alone becomes one goal with a starting amount", () => {
	assert.deepEqual(chipGoals(["Money left at month end"], TODAY), [
		{
			type: "save_toward",
			originalWords: "Money left at month end",
			target: { amount: "20000", currency: "HUF" },
			by: "2026-12-31",
		},
	]);
	assert.deepEqual(chipGoals(["Save for something"], TODAY), [
		{
			type: "save_toward",
			originalWords: "Save for something",
			target: { amount: "100000", currency: "HUF" },
			by: "2027-06-05",
		},
	]);
	assert.deepEqual(chipGoals(["Fewer buys I regret"], TODAY), [
		{
			type: "limit",
			originalWords: "Fewer buys I regret",
			subject: "shopping",
			cap: { amount: "15000", currency: "HUF" },
			period: "week",
		},
	]);
	assert.deepEqual(chipGoals(["See where it goes"], TODAY), [
		{
			type: "limit",
			originalWords: "See where it goes",
			subject: "shopping",
			cap: { amount: "60000", currency: "HUF" },
			period: "month",
		},
	]);
	assert.deepEqual(chipGoals([], TODAY), []);
});

test("all four chips make three goals, in chip order, with one shopping limit", () => {
	const goals = chipGoals([...GOAL_CHIPS].reverse(), TODAY);
	assert.deepEqual(
		goals.map((g) => g.originalWords),
		["Money left at month end", "Save for something", "Fewer buys I regret"],
	);
	for (const g of goals) assert.ok(createGoalSchema.safeParse(g).success);
});

test("month end on Dec 31 rolls to the end of January", () => {
	const [goal] = chipGoals(["Money left at month end"], "2026-12-31");
	assert.equal(goal?.type === "save_toward" && goal.by, "2027-01-31");
});

test("amount fields keep whole digits and group them", () => {
	assert.equal(amountDigits("12 000 Ft"), "12000");
	assert.equal(amountDigits("007"), "7");
	assert.equal(amountDigits("abc"), "");
	assert.equal(groupDigits("1250000"), "1 250 000");
	assert.equal(wholeAmount("12480.50"), "12480");
});

test("dates: local today and month arithmetic", () => {
	assert.equal(isoToday(new Date(2026, 11, 5, 23, 30)), "2026-12-05");
	assert.equal(addMonths("2026-12-05", 6), "2027-06-05");
	assert.equal(addMonths("2026-08-31", 6), "2027-02-28");
	assert.equal(addMonths("2026-01-15", 12), "2027-01-15");
});

test("a clean card keeps whole-unit amounts and fits the shared schema", () => {
	const limit: CreateGoal = {
		type: "limit",
		originalWords: " less delivery ",
		subject: " delivery ",
		cap: { amount: "10000.50", currency: "HUF" },
		period: "week",
	};
	const clean = cleanCard(limit);
	assert.ok(createGoalSchema.safeParse(clean).success);
	assert.equal(clean.originalWords, "less delivery");

	const save: CreateGoal = {
		type: "save_toward",
		originalWords: "trip",
		target: { amount: "200000.00", currency: "HUF" },
		by: addMonths(TODAY, 6),
	};
	assert.ok(createGoalSchema.safeParse(cleanCard(save)).success);
	assert.equal(
		cardErrors({ ...save, by: TODAY }, TODAY).by,
		"Pick a date in the future.",
	);
});
