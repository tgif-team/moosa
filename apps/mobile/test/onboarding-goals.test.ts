import assert from "node:assert/strict";
import { test } from "node:test";
import { createGoalSchema } from "@moosa/shared";
import {
	addMonths,
	amountDigits,
	blankCard,
	canDraft,
	cardErrors,
	cleanCard,
	GOAL_CHIPS,
	goalPrompt,
	groupDigits,
	isCardValid,
	isoToday,
	wholeAmount,
	withRhythm,
} from "../lib/onboarding/goals.ts";

const TODAY = "2026-12-05";

test("the ticket's six chips, no middle dots", () => {
	assert.equal(GOAL_CHIPS.length, 6);
	for (const c of GOAL_CHIPS) assert.ok(!c.includes("·"));
});

test("chips become sentences before the user's own words", () => {
	assert.equal(
		goalPrompt(["Spend less on impulse", "Save for something"], " a trip "),
		"Spend less on impulse. Save for something. a trip",
	);
	assert.equal(goalPrompt(["Something else"], ""), "");
	assert.equal(goalPrompt([], "less delivery"), "less delivery");
	assert.ok(goalPrompt([], "x".repeat(2000)).length <= 1000);
});

test("drafting needs a chip or some words", () => {
	assert.equal(canDraft([], "  "), false);
	assert.equal(canDraft(["Something else"], ""), false);
	assert.equal(canDraft(["Pay something off"], ""), true);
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

test("a blank card needs its details before it is valid", () => {
	for (const type of ["limit", "swap", "save_toward"] as const) {
		const card = blankCard(type, "my words", TODAY);
		assert.equal(isCardValid(card, TODAY), false, type);
	}
	assert.deepEqual(
		Object.keys(cardErrors(blankCard("limit", "", TODAY), TODAY)).sort(),
		["amount", "originalWords", "subject"],
	);
});

test("a filled card is valid and cleans into the shared schema", () => {
	const card = {
		...blankCard("limit", " less delivery ", TODAY),
		subject: " delivery ",
		cap: { amount: "10000", currency: "HUF" },
	};
	assert.ok(isCardValid(card, TODAY));
	const clean = cleanCard(card);
	assert.ok(createGoalSchema.safeParse(clean).success);
	assert.equal(clean.originalWords, "less delivery");

	const save = {
		...blankCard("save_toward", "trip", TODAY),
		target: { amount: "200000.00", currency: "HUF" },
	};
	assert.ok(createGoalSchema.safeParse(cleanCard(save)).success);
	assert.equal(
		cardErrors({ ...save, by: TODAY }, TODAY).by,
		"Pick a date in the future.",
	);
});

test("a saving card's rhythm sets its first due date and clears back to once", () => {
	const saveCard = {
		...blankCard("save_toward", "car fund", "2026-12-06"),
		target: { amount: "15000", currency: "HUF" },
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

	const limitCard = blankCard("limit", "less delivery", "2026-12-06");
	assert.equal(withRhythm(limitCard, "week", "2026-12-06"), limitCard);
});
