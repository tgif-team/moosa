import assert from "node:assert/strict";
import { test } from "node:test";
import { type CreateGoal, createGoalSchema } from "@moosa/shared";
import {
	addChipWords,
	chipsToSave,
	needsSave,
	presetFor,
} from "../lib/onboarding/chip-input.ts";
import {
	addMonths,
	amountDigits,
	cardErrors,
	chipGoals,
	cleanCard,
	GOAL_CHIPS,
	GOAL_OWN_LIMITS,
	groupDigits,
	isoToday,
	knownChips,
	monthEnd,
	ownChipGoals,
	ownGoalChips,
	ownGoalText,
	ownGoalWords,
	pickChip,
	wholeAmount,
	withRhythm,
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

test("a saving card's rhythm sets its first due date and clears back to once", () => {
	const saveCard: CreateGoal = {
		type: "save_toward",
		originalWords: "car fund",
		target: { amount: "15000", currency: "HUF" },
		by: "2027-06-06",
	};
	const weekly = withRhythm(saveCard, "week", "2026-12-06");
	assert.equal(weekly.type === "save_toward" && weekly.every, "week");
	assert.equal(weekly.type === "save_toward" && weekly.by, "2026-12-13");

	const ending = { ...weekly, until: "2027-06-30" };
	const monthly = withRhythm(ending, "month", "2026-12-06");
	assert.ok(monthly.type === "save_toward");
	assert.equal(monthly.every, "month");
	assert.equal(monthly.by, "2027-01-06");
	assert.equal(monthly.until, "2027-06-30");

	const once = withRhythm(monthly, null, "2026-12-06");
	assert.ok(once.type === "save_toward");
	assert.equal(once.every, undefined);
	assert.equal(once.until, undefined);
	assert.ok(createGoalSchema.safeParse(cleanCard(once)).success);

	const limitCard: CreateGoal = {
		type: "limit",
		originalWords: "less delivery",
		subject: "",
		cap: { amount: "", currency: "HUF" },
		period: "week",
	};
	assert.equal(withRhythm(limitCard, "week", "2026-12-06"), limitCard);
});

test("own goal chips: goalText round trip, one per line", () => {
	const own = ["a summer trip", "pay off the card"];
	assert.equal(ownGoalText(own), "a summer trip\npay off the card");
	assert.deepEqual(ownGoalChips(ownGoalText(own)), own);
	assert.deepEqual(ownGoalChips("  a \n\n  b  \n"), ["a", "b"]);
	assert.deepEqual(ownGoalChips(""), []);
});

test("own goal words for drafting are joined with a full stop", () => {
	assert.equal(ownGoalWords(["a", "b"]), "a. b");
	assert.equal(ownGoalWords([]), "");
});

test("adding your own goal chip: trims, ignores blanks and repeats", () => {
	const lim = GOAL_OWN_LIMITS;
	assert.deepEqual(addChipWords([], "  a   trip ", lim, GOAL_CHIPS), {
		chips: ["a trip"],
		error: null,
	});
	assert.deepEqual(addChipWords(["a trip"], "   ", lim, GOAL_CHIPS).chips, [
		"a trip",
	]);
	assert.deepEqual(addChipWords(["a trip"], "A TRIP", lim, GOAL_CHIPS), {
		chips: ["a trip"],
		error: null,
	});
	// A preset chip's words are not added a second time.
	assert.deepEqual(
		addChipWords([], "save for something", lim, GOAL_CHIPS).chips,
		[],
	);
});

test("words that spell a preset find it, whatever the case or spacing", () => {
	assert.equal(presetFor(GOAL_CHIPS, "  SAVE for   something "), GOAL_CHIPS[1]);
	assert.equal(presetFor(GOAL_CHIPS, "a trip"), undefined);
	assert.equal(presetFor(GOAL_CHIPS, "   "), undefined);
});

test("the full-list message comes from the caller's limits", () => {
	const limits = { maxLength: 40, maxChips: 2, fullMessage: "Full." };
	assert.equal(addChipWords(["a", "b"], "c", limits).error, "Full.");
});

test("adding your own goal chip: too long or full says why", () => {
	const lim = GOAL_OWN_LIMITS;
	const long = addChipWords([], "x".repeat(121), lim, GOAL_CHIPS);
	assert.deepEqual(long.chips, []);
	assert.equal(long.error, "Keep it to 120 characters or fewer.");
	assert.equal(addChipWords([], "x".repeat(120), lim).error, null);
	const full = addChipWords(["a", "b", "c"], "d", lim, GOAL_CHIPS);
	assert.deepEqual(full.chips, ["a", "b", "c"]);
	assert.equal(
		full.error,
		"You can add up to 3 of your own. Take one off first.",
	);
});

const PRESETS = ["Studying", "Working", "Football"];
const SAVE_LIMITS = { maxLength: 40, maxChips: 4, fullMessage: "Full." };

test("chipsToSave: presets in preset order, then own chips", () => {
	assert.deepEqual(
		chipsToSave(["Football", "Studying"], ["Choir"], "", PRESETS, SAVE_LIMITS),
		{ chips: ["Studying", "Football", "Choir"] },
	);
});

test("chipsToSave: leftover typed words are added, a typed preset is picked", () => {
	assert.deepEqual(
		chipsToSave([], [], " night  shifts ", PRESETS, SAVE_LIMITS),
		{
			chips: ["night shifts"],
		},
	);
	assert.deepEqual(
		chipsToSave(["Football"], [], "studying", PRESETS, SAVE_LIMITS),
		{
			chips: ["Studying", "Football"],
		},
	);
	assert.deepEqual(
		chipsToSave(["Studying"], [], "STUDYING", PRESETS, SAVE_LIMITS),
		{
			chips: ["Studying"],
		},
	);
});

test("chipsToSave: a full list says so, also for a typed preset", () => {
	assert.deepEqual(
		chipsToSave(["Working"], ["a", "b", "c"], "Studying", PRESETS, SAVE_LIMITS),
		{ full: "Full." },
	);
	assert.deepEqual(
		chipsToSave(["Working"], ["a", "b", "c"], "d", PRESETS, SAVE_LIMITS),
		{ full: "Full." },
	);
});

test("needsSave: unchanged or empty-and-nothing-loaded skips, emptying saves", () => {
	assert.equal(needsSave([], []), false);
	assert.equal(needsSave(["Studying", "Choir"], ["Choir", "Studying"]), false);
	assert.equal(needsSave(["Studying"], ["Studying", "Choir"]), true);
	assert.equal(needsSave([], ["Studying"]), true);
	assert.equal(needsSave(["Studying"], []), true);
});

test("ownChipGoals: your own words always become a valid goal", () => {
	const goals = ownChipGoals(["save for girlfriend", "new bike"], "2026-12-06");
	assert.deepEqual(goals, [
		{
			type: "save_toward",
			originalWords: "save for girlfriend",
			target: { amount: "100000", currency: "HUF" },
			by: "2027-06-06",
		},
		{
			type: "save_toward",
			originalWords: "new bike",
			target: { amount: "100000", currency: "HUF" },
			by: "2027-06-06",
		},
	]);
	for (const goal of goals) assert.ok(createGoalSchema.safeParse(goal).success);
	assert.deepEqual(ownChipGoals([], "2026-12-06"), []);
});
