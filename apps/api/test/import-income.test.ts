import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Mapping } from "../src/lib/import/layout";
import { normalise } from "../src/lib/import/normalise";

const mapping: Mapping = {
	layout: "test",
	headerRow: 0,
	date: 0,
	description: [1],
	amount: 2,
	currency: 3,
	type: 4,
};

const records = [
	["Date", "Description", "Amount", "Currency", "Type"],
	["2026-11-01", "Salary ACME Kft", "450000.00", "HUF", "CARD_PAYMENT"],
	["2026-11-02", "Kovacs Anna", "5000.00", "HUF", "TRANSFER_IN"],
	["2026-11-03", "Top-up from own account", "20000.00", "HUF", "TOPUP"],
	["2026-11-04", "LIDL BUDAPEST", "-3500.00", "HUF", "CARD_PAYMENT"],
];

describe("normalise incomes", () => {
	const r = normalise(records, mapping);

	test("money in from others becomes an income candidate", () => {
		assert.equal(r.incomes.length, 2);
		const [salary, person] = r.incomes;
		assert.equal(salary?.category, "salary");
		assert.equal(salary?.amount, "450000");
		assert.equal(salary?.currency, "HUF");
		assert.equal(salary?.day, "2026-11-01");
		assert.equal(salary?.payerName, "Salary Acme Kft");
		assert.equal(salary?.payerKey, "salaryacmekft");
		assert.equal(person?.category, null);
		assert.equal(person?.payerName, "Kovacs Anna");
		assert.equal(person?.payerKey, "kovacsanna");
	});

	test("own top-up is a transfer, not an income", () => {
		assert.equal(r.skipped.transfers, 1);
		assert.ok(!r.incomes.some((i) => i.cents === 2_000_000));
	});

	test("purchases and skipped counts are unchanged", () => {
		assert.equal(r.candidates.length, 1);
		assert.equal(r.candidates[0]?.merchantName, "Lidl");
		assert.equal(r.candidates[0]?.amount, "3500");
		assert.equal(r.skipped.income, 2);
		assert.equal(r.skipped.unparsable, 0);
	});
});
