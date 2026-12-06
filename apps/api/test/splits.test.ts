import assert from "node:assert/strict";
import { test } from "node:test";
import {
	findSplits,
	type SplitIncoming,
	type SplitPurchase,
} from "../src/lib/money/splits";

const NOW = new Date("2026-12-06T12:00:00Z");

const buy = (
	id: string,
	key: string,
	amount: string,
	day: string,
	over: Partial<SplitPurchase> = {},
): SplitPurchase => ({
	id,
	key,
	amount,
	currency: "HUF",
	occurredAt: new Date(`${day}T12:00:00Z`),
	category: "transport",
	fixedCost: false,
	...over,
});

const back = (
	id: string,
	key: string,
	amount: string,
	day: string,
	over: Partial<SplitIncoming> = {},
): SplitIncoming => ({
	id,
	key,
	amount,
	currency: "HUF",
	occurredAt: new Date(`${day}T12:00:00Z`),
	category: null,
	personLike: true,
	...over,
});

const U1 = buy("U1", "uber", "4671.00", "2026-11-13");
const U2 = buy("U2", "uber", "5120.00", "2026-12-04");
const P9 = buy("P9", "tesco", "9000.00", "2026-11-30", {
	category: "groceries",
});
const purchases = [U1, U2, P9];
const I1 = back("I1", "annakovacs", "2335.00", "2026-11-14");
const I2 = back("I2", "annakovacs", "2500.00", "2026-12-05");
const SALARY = back("S1", "acmekft", "450000.00", "2026-12-01", {
	personLike: false,
});

test("the first pair is offered by amount and day, not learned", () => {
	const [first] = findSplits(purchases, [I1], [], NOW);
	assert.deepEqual(first, {
		moneyInId: "I1",
		transactionId: "U1",
		part: "half",
		learned: false,
		yours: "2336.00",
		currency: "HUF",
	});
});

test("after the first is confirmed, the second is learned and comes first", () => {
	const done = [
		{
			transactionId: "U1",
			moneyInId: "I1",
			purchaseKey: "uber",
			payerKey: "annakovacs",
			amount: "2335.00",
		},
	];
	const offers = findSplits(purchases, [I1, I2, SALARY], done, NOW);
	assert.deepEqual(
		offers.map((o) => [o.moneyInId, o.transactionId, o.learned]),
		[["I2", "U2", true]],
	);
});

test("never offered: another currency, 4 days later, a bill, a transfer, a company payer", () => {
	assert.deepEqual(findSplits([U1], [{ ...I1, currency: "EUR" }], [], NOW), []);
	assert.deepEqual(
		findSplits(
			[U1],
			[back("L", "annakovacs", "2335.00", "2026-11-17")],
			[],
			NOW,
		),
		[],
	);
	assert.deepEqual(findSplits([{ ...U1, fixedCost: true }], [I1], [], NOW), []);
	assert.deepEqual(
		findSplits([{ ...U1, category: "transfer" }], [I1], [], NOW),
		[],
	);
	assert.deepEqual(
		findSplits([U1], [{ ...I1, personLike: false }], [], NOW),
		[],
	);
});

test("repayments never exceed the purchase", () => {
	const three = [0, 1, 2].map((n) => ({
		...I1,
		id: `H${n}`,
		amount: "2335.00",
	}));
	assert.equal(findSplits([U1], three, [], NOW).length, 2);
});

test("a third and a quarter are found by the nearest part", () => {
	assert.equal(
		findSplits(
			[buy("D", "pizza", "9000.00", "2026-12-01")],
			[back("T", "bela", "3000.00", "2026-12-02")],
			[],
			NOW,
		)[0]?.part,
		"third",
	);
	assert.equal(
		findSplits(
			[buy("D", "pizza", "9000.00", "2026-12-01")],
			[back("Q", "bela", "2300.00", "2026-12-02")],
			[],
			NOW,
		)[0]?.part,
		"quarter",
	);
});

test("older than 30 days, saved, already linked or answered otherwise is never offered", () => {
	const old = buy("O", "uber", "4000.00", "2026-11-03");
	assert.deepEqual(
		findSplits([old], [back("X", "a", "2000.00", "2026-11-05")], [], NOW),
		[],
	);
	assert.deepEqual(
		findSplits([{ ...U1, category: "saved" }], [I1], [], NOW),
		[],
	);
	assert.deepEqual(
		findSplits(
			[U1],
			[I1],
			[
				{
					transactionId: "U1",
					moneyInId: "I1",
					purchaseKey: "uber",
					payerKey: "annakovacs",
					amount: "2335.00",
				},
			],
			NOW,
		),
		[],
	);
	assert.deepEqual(
		findSplits([U1], [{ ...I1, category: "salary" }], [], NOW),
		[],
	);
	assert.equal(
		findSplits([U1], [{ ...I1, category: "paid_back" }], [], NOW).length,
		1,
	);
});
