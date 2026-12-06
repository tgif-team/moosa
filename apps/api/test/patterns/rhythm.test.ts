// #272: shop, streak and window of a pattern, read from what is stored.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Transaction } from "@moosa/shared";
import {
	shopOf,
	streakOf,
	streakUnit,
	windowOf,
} from "../../src/lib/patterns/rhythm";

const tx = (merchantName: string | null): Transaction => ({
	id: "00000000-0000-4000-8000-000000000001",
	money: { amount: "3000", currency: "HUF" },
	merchantRaw: "X",
	merchantName,
	category: "fast_food",
	occurredAt: "2026-12-01T16:25:00.000Z",
	source: "seed",
});
const day = (...names: (string | null)[]) => ({ transactions: names.map(tx) });

test("one shop on nearly every matched day is the shop", () => {
	assert.equal(
		shopOf([
			day("Burger King"),
			day("Burger King"),
			day("Burger King"),
			day("Burger King"),
			day("KFC"),
		]),
		"Burger King",
	);
});

test("spread over several shops, or too few days, is no shop", () => {
	assert.equal(
		shopOf([
			day("Burger King"),
			day("KFC"),
			day("Burger King"),
			day("McDonald's"),
		]),
		null,
	);
	assert.equal(shopOf([day("Burger King"), day("Burger King")]), null);
	assert.equal(shopOf([day(null), day(null), day(null)]), null);
	assert.equal(shopOf([]), null);
});

test("two purchases at one shop on a day count that day once", () => {
	assert.equal(
		shopOf([
			day("Burger King", "Burger King"),
			day("KFC"),
			day("KFC"),
			day("KFC"),
		]),
		null,
	);
});

test("the streak counts back from the latest occasion", () => {
	const o = (...h: boolean[]) =>
		h.map((happened, i) => ({ date: `2026-11-0${i + 1}`, happened }));
	assert.equal(streakOf(o(false, true, true, true, true, true)), 5);
	assert.equal(streakOf(o(true, true, true, true, false)), 0);
	assert.equal(streakOf(o(true, false, true, true)), 2);
	assert.equal(streakOf(undefined), 0);
	assert.equal(streakUnit({ weekday: "tue" }), "weeks");
	assert.equal(streakUnit({ weekday: null }), "times");
});

test("a window needs a weekday and a usual time", () => {
	assert.deepEqual(windowOf({ weekday: "tue" }, "17:25"), {
		weekday: "tue",
		time: "17:25",
	});
	assert.equal(windowOf({ weekday: null }, "17:25"), null);
	assert.equal(windowOf({ weekday: "tue" }, null), null);
});
