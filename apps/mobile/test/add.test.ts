import assert from "node:assert/strict";
import { test } from "node:test";
import {
	amountDigits,
	amountError,
	amountErrors,
	amountShown,
	occurredAtFor,
	purchaseBody,
	WHEN_OPTIONS,
	whatError,
	whatErrors,
} from "../lib/add.ts";

// Local wall times, so the tests hold in any time zone.
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);

test("Now is the moment of the tap, with a real time", () => {
	const now = at(6, 18, 40);
	assert.deepEqual(occurredAtFor("Now", now), {
		occurredAt: now.toISOString(),
		dateOnly: false,
	});
});

test("Earlier today is today at 12:00, date-only", () => {
	assert.deepEqual(occurredAtFor("Earlier today", at(6, 18, 40)), {
		occurredAt: at(6, 12).toISOString(),
		dateOnly: true,
	});
});

test("Earlier today before noon is now, never in the future", () => {
	const now = at(6, 9, 15);
	assert.deepEqual(occurredAtFor("Earlier today", now), {
		occurredAt: now.toISOString(),
		dateOnly: true,
	});
});

test("Yesterday is yesterday at 12:00, date-only, across a month", () => {
	assert.deepEqual(occurredAtFor("Yesterday", at(6, 0, 30)), {
		occurredAt: at(5, 12).toISOString(),
		dateOnly: true,
	});
	assert.equal(
		occurredAtFor("Yesterday", new Date(2026, 11, 1, 8)).occurredAt,
		new Date(2026, 10, 30, 12).toISOString(),
	);
});

test("the when pills read in order", () => {
	assert.deepEqual(WHEN_OPTIONS, ["Now", "Earlier today", "Yesterday"]);
});

test("the amount keeps digits only and shows thousands apart", () => {
	assert.equal(amountDigits("4 200 Ft"), "4200");
	assert.equal(amountDigits("007"), "7");
	assert.equal(amountDigits("0"), "0");
	assert.equal(amountDigits(""), "");
	assert.equal(amountShown("4200"), "4 200");
	assert.equal(amountShown("1290000"), "1 290 000");
	assert.equal(amountShown(""), "");
});

test("amount and words say what's missing, kindly", () => {
	assert.equal(amountError(""), amountErrors.empty);
	assert.equal(amountError("0"), amountErrors.empty);
	assert.equal(amountError("10000000"), null);
	assert.equal(amountError("10000001"), amountErrors.tooMuch);
	assert.equal(amountErrors.tooMuch.includes("10 000 000 Ft"), true);
	assert.equal(whatError("  "), whatErrors.empty);
	assert.equal(whatError("Lunch"), null);
	assert.equal(whatError("x".repeat(81)), whatErrors.tooLong);
});

test("a draft becomes a request body only when it's complete", () => {
	const now = at(6, 18, 40);
	assert.equal(
		purchaseBody({ digits: "", what: "Lunch", when: "Now", kind: null }, now),
		null,
	);
	assert.equal(
		purchaseBody({ digits: "900", what: " ", when: "Now", kind: null }, now),
		null,
	);
	assert.deepEqual(
		purchaseBody(
			{
				digits: "1290",
				what: "  Lunch at the canteen ",
				when: "Now",
				kind: null,
			},
			now,
		),
		{
			amount: "1290",
			currency: "HUF",
			what: "Lunch at the canteen",
			occurredAt: now.toISOString(),
			dateOnly: false,
		},
	);
	assert.deepEqual(
		purchaseBody(
			{ digits: "3200", what: "Canteen", when: "Yesterday", kind: "needed" },
			now,
		),
		{
			amount: "3200",
			currency: "HUF",
			what: "Canteen",
			occurredAt: at(5, 12).toISOString(),
			dateOnly: true,
			kind: "needed",
		},
	);
});

test("no middle dots in the sheet's words", async () => {
	const { addCopy } = await import("../lib/add.ts");
	const words = Object.values(addCopy)
		.map((v) => (typeof v === "function" ? v("good") : v))
		.join(" ");
	assert.equal(words.includes("·"), false);
});
