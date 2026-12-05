import assert from "node:assert/strict";
import { test } from "node:test";
import type { HabitSummary } from "@moosa/shared";
import {
	coveredPhrase,
	foundSummary,
	importErrorText,
	listPhrase,
	pickedFileError,
	roundForDisplay,
	spendingGuess,
} from "../lib/onboarding/purchases.ts";

const summary: HabitSummary = {
	period: { from: "2026-09-01", to: "2026-11-30" },
	daysCovered: 91,
	purchases: 214,
	currency: "HUF",
	otherCurrencyPurchases: 0,
	fixedCosts: { purchases: 6, monthly: 180000 },
	usualMonthlyFlexible: 152000,
	usualPerWeekday: {},
	topCategories: [
		{
			category: "groceries",
			label: "Groceries",
			amount: 1,
			share: 0.3,
			purchases: 1,
		},
		{
			category: "eating_out",
			label: "Eating out",
			amount: 1,
			share: 0.2,
			purchases: 1,
		},
		{
			category: "transport",
			label: "Transport",
			amount: 1,
			share: 0.1,
			purchases: 1,
		},
		{ category: "other", label: "Other", amount: 1, share: 0.1, purchases: 1 },
	],
	timeOfDay: null,
	patterns: ["Most of your spending happens after 6 pm.", "b", "c", "d"],
	learning: { daysWithData: 80, purchases: 214, stage: "full" },
};

test("the found summary reads like the ticket, never raw rows", () => {
	const f = foundSummary(summary);
	assert.equal(f.headline, "We found 214 purchases over about 3 months.");
	assert.equal(f.period, "1 September 2026 to 30 November 2026");
	assert.equal(
		f.topLine,
		"You spend most on groceries, eating out and transport.",
	);
	assert.equal(f.usualMonthly, "152 000 Ft");
	assert.equal(f.patterns.length, 3);
	const withOther = foundSummary({
		...summary,
		topCategories: [summary.topCategories[3], ...summary.topCategories].filter(
			(c) => c !== undefined,
		),
	});
	assert.equal(
		withOther.topLine,
		"You spend most on groceries, eating out and transport.",
	);
	for (const line of [f.headline, f.topLine ?? "", ...f.patterns])
		assert.ok(!line.includes("·"));
});

test("small summaries: one purchase, no categories, no period", () => {
	const f = foundSummary({
		...summary,
		purchases: 1,
		daysCovered: 1,
		period: null,
		topCategories: [],
		usualMonthlyFlexible: 0,
	});
	assert.equal(f.headline, "We found 1 purchase over 1 day.");
	assert.equal(f.period, null);
	assert.equal(f.topLine, null);
	assert.equal(f.usualMonthly, null);
});

test("phrases", () => {
	assert.equal(coveredPhrase(20), "3 weeks");
	assert.equal(coveredPhrase(5), "5 days");
	assert.equal(listPhrase(["a"]), "a");
	assert.equal(listPhrase(["a", "b"]), "a and b");
});

test("the spending guess maps flexible monthly spend to a range", () => {
	assert.equal(spendingGuess(summary), "150k_250k");
	assert.equal(
		spendingGuess({ ...summary, usualMonthlyFlexible: 49999 }),
		"under_50k",
	);
	assert.equal(
		spendingGuess({ ...summary, usualMonthlyFlexible: 400000 }),
		"400k_plus",
	);
	assert.equal(spendingGuess({ ...summary, currency: "EUR" }), null);
	assert.equal(spendingGuess({ ...summary, daysCovered: 10 }), null);
	assert.equal(spendingGuess(null), null);
});

test("picked files are checked before reading", () => {
	assert.equal(pickedFileError({ name: "export.CSV", size: 1000 }), null);
	assert.ok(pickedFileError({ name: "statement.pdf", size: 1000 }));
	assert.ok(pickedFileError({ name: "big.csv", size: 3 * 1024 * 1024 }));
	assert.equal(pickedFileError({ name: "a.csv" }), null);
});

test("errors: a 400 shows the server's words as is", () => {
	assert.equal(
		importErrorText(400, {
			error: "This file has no purchases.",
			code: "no_purchases",
		}),
		"This file has no purchases.",
	);
	assert.match(importErrorText(404, null), /isn't available/);
	assert.match(importErrorText(0, null), /couldn't read/);
	assert.match(importErrorText(500, { error: "stack" }), /couldn't read/);
});

test("display rounding: nearest 1 000 above 20 000, nearest 100 below", () => {
	assert.equal(roundForDisplay(345187), 345000);
	assert.equal(roundForDisplay(345500), 346000);
	assert.equal(roundForDisplay(20000), 20000);
	assert.equal(roundForDisplay(19949), 19900);
	assert.equal(roundForDisplay(1249), 1200);
	assert.equal(
		foundSummary({ ...summary, usualMonthlyFlexible: 345187 }).usualMonthly,
		"345\u00a0000\u00a0Ft",
	);
});
