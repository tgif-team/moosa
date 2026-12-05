import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanMerchant } from "../src/lib/notification";

test("#225: brands from raw bank text", () => {
	const cases: [string, string, string][] = [
		["HU SV SVX Budapest Astoria Starbucks", "Starbucks", "coffee"],
		["Uber Payments BV", "Uber", "transport"],
		["UBER *TRIP", "Uber", "transport"],
		["UBER *EATS", "Uber Eats", "delivery"],
		["Bolt Food", "Bolt Food", "delivery"],
		["Bolt.eu/o/2412", "Bolt", "transport"],
		["TESCO ARUHAZ BUDAORS", "Tesco", "groceries"],
	];
	for (const [raw, merchantName, category] of cases)
		assert.deepEqual(cleanMerchant(raw), { merchantName, category }, raw);
	assert.equal(cleanMerchant("Suber Kft").merchantName, null);
});
