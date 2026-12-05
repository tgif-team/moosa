import assert from "node:assert/strict";
import { test } from "node:test";
import {
	describeGoal,
	formatDate,
	formatMoney,
	learningFraction,
	scoreFraction,
	scoreTier,
	splitMoney,
	tierLabel,
} from "../lib/display.ts";

test("scoreTier boundaries", () => {
	assert.equal(scoreTier(100), "good");
	assert.equal(scoreTier(67), "good");
	assert.equal(scoreTier(66), "okay");
	assert.equal(scoreTier(40), "okay");
	assert.equal(scoreTier(39), "low");
	assert.equal(scoreTier(0), "low");
	assert.equal(scoreTier(140), "good");
	assert.equal(scoreTier(-5), "low");
	assert.equal(scoreTier(Number.NaN), "low");
});

test("tierLabel gives the guilt-free word for each tier", () => {
	assert.equal(tierLabel("good"), "on track");
	assert.equal(tierLabel("okay"), "mindful");
	assert.equal(tierLabel("low"), "heavier day");
});

test("scoreFraction maps 0..100 to 0..1, clamped", () => {
	assert.equal(scoreFraction(0), 0);
	assert.equal(scoreFraction(72), 0.72);
	assert.equal(scoreFraction(100), 1);
	assert.equal(scoreFraction(140), 1);
	assert.equal(scoreFraction(-5), 0);
	assert.equal(scoreFraction(Number.NaN), 0);
});

test("learningFraction is day / total, clamped", () => {
	assert.equal(learningFraction(2), 2 / 7);
	assert.equal(learningFraction(0), 0);
	assert.equal(learningFraction(9), 1);
	assert.equal(learningFraction(3, 4), 0.75);
	assert.equal(learningFraction(Number.NaN), 0);
});

test("splitMoney formats HUF with NBSP thousands and no decimals", () => {
	assert.deepEqual(splitMoney({ amount: "4200", currency: "HUF" }), {
		value: "4 200",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "12480.50", currency: "HUF" }), {
		value: "12 481",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "1250000", currency: "HUF" }), {
		value: "1 250 000",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "0", currency: "HUF" }), {
		value: "0",
		unit: "Ft",
	});
	assert.deepEqual(splitMoney({ amount: "1234.5", currency: "EUR" }), {
		value: "1 234.50",
		unit: "EUR",
	});
	assert.equal(formatMoney({ amount: "450", currency: "HUF" }), "450 Ft");
});

test("describeGoal turns each goal type into a label and a sentence", () => {
	assert.deepEqual(
		describeGoal({
			type: "limit",
			originalWords: "spend less on delivery",
			subject: "delivery",
			cap: { amount: "10000", currency: "HUF" },
			period: "week",
		}),
		{ kind: "Limit", title: "Up to 10\u00A0000\u00A0Ft a week on delivery" },
	);
	assert.deepEqual(
		describeGoal({
			type: "swap",
			originalWords: "cook more",
			situation: "after the gym",
			avoid: "delivery",
			prefer: "a home-cooked meal",
		}),
		{
			kind: "Swap",
			title: "A home-cooked meal instead of delivery, after the gym",
		},
	);
	assert.deepEqual(
		describeGoal({
			type: "save_toward",
			originalWords: "save for a trip",
			target: { amount: "150000", currency: "HUF" },
			by: "2027-03-01",
		}),
		{ kind: "Saving", title: "150\u00A0000\u00A0Ft by 1 March 2027" },
	);
});

test("formatDate reads the date as written, with no time zone shift", () => {
	assert.equal(formatDate("2026-12-31"), "31 December 2026");
	assert.equal(formatDate("2027-01-01"), "1 January 2027");
});
