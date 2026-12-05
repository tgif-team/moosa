import assert from "node:assert/strict";
import { test } from "node:test";
import {
	defaultBudget,
	detectStreams,
	guessKind,
	type IncomeRow,
} from "../src/lib/money/recurring";

let n = 0;
const pay = (
	payerName: string | null,
	amount: string,
	day: string,
	category: string | null = null,
): IncomeRow => ({
	id: `id${n++}`,
	payerKey: (payerName ?? "x").toLowerCase().replace(/[^a-z0-9]/g, ""),
	payerName,
	amount,
	currency: "HUF",
	category,
	occurredAt: new Date(`${day}T12:00:00Z`),
});

test("a company paying monthly with a steady amount is salary, assumed", () => {
	const [s, ...rest] = detectStreams([
		pay("ACME Kft", "250000", "2026-09-10"),
		pay("ACME Kft", "262000", "2026-10-10"),
		pay("ACME Kft", "248000", "2026-11-10"),
	]);
	assert.equal(rest.length, 0);
	assert.ok(s);
	assert.equal(s.kind, "salary");
	assert.equal(s.assumed, true);
	assert.equal(s.rhythm, "monthly");
	assert.equal(s.typical, 25_000_000);
	assert.equal(s.next.toISOString().slice(0, 10), "2026-12-10");
});

test("rhythms, the user's answer, and what is never regular income", () => {
	const streams = detectStreams([
		pay("Fürge Diák Iskolaszövetkezet", "40000", "2026-11-01"),
		pay("Fürge Diák Iskolaszövetkezet", "46000", "2026-11-15"),
		pay("Fürge Diák Iskolaszövetkezet", "42000", "2026-11-29"),
		pay("Kovács Éva", "50000", "2026-10-01", "allowance"),
		pay("Kovács Éva", "50000", "2026-11-01", "allowance"),
		pay("Kovács Béla", "3000", "2026-10-03"),
		pay("Kovács Béla", "3000", "2026-11-03"),
		pay("Shop", "5000", "2026-10-05", "refund"),
		pay("Shop", "5000", "2026-11-05", "refund"),
		pay("Random Bt", "10000", "2026-10-01"),
		pay("Random Bt", "10000", "2026-10-20"),
		pay("Wobbly Kft", "100000", "2026-10-01"),
		pay("Wobbly Kft", "200000", "2026-11-01"),
	]);
	assert.deepEqual(
		streams.map((s) => [s.name, s.rhythm, s.kind, s.assumed]),
		[
			["Fürge Diák Iskolaszövetkezet", "biweekly", "salary", true],
			["Kovács Éva", "monthly", "allowance", false],
			["Kovács Béla", "monthly", null, false],
		],
	);
});

test("payers name what they pay", () => {
	assert.equal(guessKind("Diákhitel Központ Zrt"), "student_loan");
	assert.equal(guessKind("Magyar Államkincstár"), "benefit");
	assert.equal(guessKind("Budapesti Corvinus Egyetem"), "scholarship");
	assert.equal(guessKind("Kovács Anna"), null);
});

test("the default budget is regular income minus bills, without loans", () => {
	const streams = detectStreams([
		pay("ACME Kft", "250000", "2026-10-10"),
		pay("ACME Kft", "250000", "2026-11-10"),
		pay("Diákhitel Központ", "75000", "2026-10-15"),
		pay("Diákhitel Központ", "75000", "2026-11-15"),
		pay("Anyu", "40000", "2026-10-01", "allowance"),
		pay("Anyu", "40000", "2026-11-01", "allowance"),
	]);
	const b = defaultBudget(streams, { cents: 12_345_600, currency: "HUF" });
	assert.ok(b);
	assert.equal(b.income, 29_000_000);
	assert.equal(b.fixed, 12_345_600);
	assert.equal(b.budget, 16_600_000);
	assert.equal(b.payday?.toISOString().slice(0, 10), "2026-12-01");
	assert.equal(defaultBudget([], { cents: 0, currency: null }), null);
});
