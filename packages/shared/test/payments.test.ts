import assert from "node:assert/strict";
import { test } from "node:test";
import {
	IN_CATEGORIES,
	OUT_CATEGORIES,
	splitOfferSchema,
	transactionSchema,
} from "../src/index";

const money = { amount: "3000.00", currency: "HUF" };
const at = "2026-12-01T16:40:00Z";
const offer = {
	moneyInId: "00000000-0000-0000-0000-000000000002",
	transactionId: "00000000-0000-0000-0000-000000000001",
	part: "half",
	learned: false,
	yours: money,
	purchase: { name: "Pizza Place", paid: money, occurredAt: at },
	back: { from: "Anna", amount: money, occurredAt: at },
};
const tx = {
	id: "00000000-0000-0000-0000-000000000001",
	money,
	merchantRaw: "PIZZA PLACE BUDAPEST",
	merchantName: "Pizza Place",
	category: "restaurant",
	occurredAt: at,
	source: "bank",
};

test("OUT_CATEGORIES offers saved, gift and health but not dont_remember", () => {
	assert.equal(OUT_CATEGORIES.includes("saved"), true);
	assert.equal(OUT_CATEGORIES.includes("gift"), true);
	assert.equal(OUT_CATEGORIES.includes("health"), true);
	assert.equal(OUT_CATEGORIES.includes("dont_remember"), false);
});

test("IN_CATEGORIES offers paid_back", () => {
	assert.equal(IN_CATEGORIES.includes("paid_back"), true);
});

test("splitOfferSchema accepts the known parts only", () => {
	assert.equal(splitOfferSchema.safeParse(offer).success, true);
	assert.equal(
		splitOfferSchema.safeParse({ ...offer, part: "fifth" }).success,
		false,
	);
});

test("transactionSchema parses a transaction with and without paid", () => {
	assert.deepEqual(transactionSchema.parse(tx), tx);
	const split = {
		...tx,
		money: { amount: "1500.00", currency: "HUF" },
		paid: money,
		purpose: null,
	};
	assert.deepEqual(transactionSchema.parse(split), split);
});
