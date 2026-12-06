import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetForAi } from "../../src/lib/money/budget";

const budget = (monthly: string, spent: string) =>
	({
		source: "yours",
		monthly: { amount: monthly, currency: "HUF" },
		income: null,
		fixed: null,
		spent: { amount: spent, currency: "HUF" },
		daysLeft: 10,
		payday: null,
		streams: [],
	}) as unknown as Parameters<typeof budgetForAi>[0];

test("the model gets what is left of the budget, so it never subtracts", () => {
	assert.deepEqual(
		budgetForAi(budget("200000.00", "61200.00"))?.leftThisMonth,
		{
			amount: "138800.00",
			currency: "HUF",
		},
	);
	assert.equal(
		budgetForAi(budget("50000.00", "61200.00"))?.leftThisMonth?.amount,
		"-11200.00",
	);
});
