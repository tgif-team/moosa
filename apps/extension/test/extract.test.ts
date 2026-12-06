import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sumPrices } from "../src/extract";

const eur = (amount: string) => ({ amount, currency: "EUR" });

describe("sumPrices", () => {
	it("uses a single item's price", () => {
		assert.deepEqual(sumPrices([eur("24.90")]), eur("24.90"));
	});

	it("adds prices in cents", () => {
		assert.deepEqual(sumPrices([eur("24.90"), eur("6.50")]), eur("31.40"));
		assert.deepEqual(sumPrices([eur("0.10"), eur("0.20")]), eur("0.30"));
	});

	it("is null when an item has no price", () => {
		assert.equal(sumPrices([eur("24.90"), null]), null);
		assert.equal(sumPrices([null, eur("24.90")]), null);
	});

	it("is null for mixed currencies", () => {
		assert.equal(
			sumPrices([eur("24.90"), { amount: "5000", currency: "HUF" }]),
			null,
		);
	});

	it("is null with no items", () => {
		assert.equal(sumPrices([]), null);
	});
});
