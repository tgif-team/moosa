import assert from "node:assert/strict";
import { test } from "node:test";
import {
	dayLabel,
	type PurchaseRow,
	packPurchase,
	purchaseTitle,
	RECENT_MAX,
	recentFor,
} from "../../src/lib/moosa/purchases";

const row = (over: Partial<PurchaseRow>): PurchaseRow => ({
	id: "a",
	merchantRaw: "WOLT",
	merchantName: "Wolt",
	category: "delivery",
	amount: "4890.00",
	currency: "HUF",
	occurredAt: new Date("2026-12-05T23:20:00+01:00"),
	dateOnly: false,
	fixedCost: false,
	...over,
});

const TODAY = "2026-12-06";

test("a day is said the way a person would", () => {
	assert.equal(dayLabel("2026-12-06", TODAY), "today");
	assert.equal(dayLabel("2026-12-05", TODAY), "yesterday");
	assert.equal(dayLabel("2026-12-03", TODAY), "Thursday");
	assert.equal(dayLabel("2026-11-30", TODAY), "Monday");
	assert.equal(dayLabel("2026-11-19", TODAY), "Thu 19 Nov");
});

test("a purchase is shaped for the model without ids or private names", () => {
	assert.deepEqual(packPurchase(row({}), TODAY), {
		day: "yesterday",
		time: "23:20",
		merchant: "Wolt",
		category: "food delivery",
		amount: "4890.00",
		currency: "HUF",
	});
	assert.equal(
		packPurchase(row({ category: null, merchantName: "Kovács Anna" }), TODAY)
			.merchant,
		null,
	);
	assert.equal(packPurchase(row({ dateOnly: true }), TODAY).time, null);
	assert.equal(
		packPurchase(
			row({ occurredAt: new Date("2026-12-06T00:30:00+01:00") }),
			TODAY,
		).day,
		"today",
	);
});

test("a split purchase carries the user's part and what was paid", () => {
	const p = packPurchase(row({ amount: "2336.00", paid: "4671.00" }), TODAY);
	assert.equal(p.amount, "2336.00");
	assert.equal(p.paid, "4671.00");
});

test("a hand-added purchase keeps the user's name for it, unless it is a person's", () => {
	const manual = (over: Partial<PurchaseRow>) =>
		({ ...row(over), source: "manual" }) as PurchaseRow;
	assert.equal(
		purchaseTitle(
			manual({ merchantName: "Bank transfer", category: "other" }),
			TODAY,
		),
		"Bank transfer · 4 890 Ft · yesterday",
	);
	assert.equal(
		packPurchase(manual({ merchantName: "popcorn", category: null }), TODAY)
			.merchant,
		"popcorn",
	);
	assert.equal(
		packPurchase(
			manual({
				merchantName: null,
				merchantRaw: "Bank  transfer",
				category: "other",
			}),
			TODAY,
		).merchant,
		"Bank transfer",
	);
	assert.equal(
		packPurchase(
			manual({ merchantName: "a".repeat(41), category: null }),
			TODAY,
		).merchant,
		null,
	);
	assert.equal(
		packPurchase(manual({ merchantName: "Kovács Anna", category: null }), TODAY)
			.merchant,
		null,
	);
	assert.equal(
		purchaseTitle(
			row({ merchantName: "Bank transfer", category: "other" }),
			TODAY,
		),
		"Other · 4 890 Ft · yesterday",
	);
});

test("a title always names something", () => {
	assert.equal(purchaseTitle(row({}), TODAY), "Wolt · 4 890 Ft · yesterday");
	assert.equal(
		purchaseTitle(row({ merchantName: null, merchantRaw: "CARD" }), TODAY),
		"Food delivery · 4 890 Ft · yesterday",
	);
	assert.equal(
		purchaseTitle(
			row({ merchantName: null, merchantRaw: "CARD", category: null }),
			TODAY,
		),
		"A purchase · 4 890 Ft · yesterday",
	);
	assert.equal(
		purchaseTitle(row({ amount: "12.50", currency: "EUR" }), TODAY),
		"Wolt · 12.50 EUR · yesterday",
	);
});

test("recent leaves fixed costs out, caps at forty and numbers from the newest", () => {
	const rows = [
		row({ id: "a" }),
		row({ id: "rent", fixedCost: true }),
		row({ id: "b" }),
	];
	const { recent, purchases } = recentFor(
		rows,
		new Map([["b", "planned"]]),
		TODAY,
	);
	assert.deepEqual(
		recent.map((r) => r.ref),
		["p1", "p2"],
	);
	assert.equal(recent[1]?.said, "planned");
	assert.equal(purchases.get("p2")?.id, "b");
	const many = Array.from({ length: 45 }, (_, i) => row({ id: String(i) }));
	assert.equal(recentFor(many, new Map(), TODAY).recent.length, RECENT_MAX);
});
