import assert from "node:assert/strict";
import { test } from "node:test";
import { brandOf } from "../src/lib/categorise/brands";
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

test("#233: known shops have a brand and a category", () => {
	const cases: [string, string, string][] = [
		["BIOTECH USA MAMMUT", "Biotech USA", "fitness"],
		["Biotech Usa Mammut", "Biotech USA", "fitness"],
		["SCITEC NUTRITION ALLEE", "Scitec Nutrition", "fitness"],
		["BENU GYOGYSZERTAR 12", "BENU", "health"],
		["INTERSPAR BUDAORS", "Interspar", "groceries"],
		["MOL BUBI", "MOL Bubi", "transport"],
		["Lidl Budapest", "Lidl", "groceries"],
		["Starbucks Westend", "Starbucks", "coffee"],
	];
	for (const [raw, merchantName, category] of cases)
		assert.deepEqual(cleanMerchant(raw), { merchantName, category }, raw);
	assert.deepEqual(brandOf(null, "Uber Payments BV"), {
		merchantName: "Uber",
		category: "transport",
	});
	assert.equal(brandOf("Kovács Anna"), null);
});

test("#264: operator companies and AI subscriptions have a brand", () => {
	assert.deepEqual(cleanMerchant("FUSION BEFEKTETESI ZRT BUDAPEST"), {
		merchantName: "Burger King",
		category: "fast_food",
	});
	assert.deepEqual(cleanMerchant("Anthropic Claude subscription"), {
		merchantName: "Claude (Anthropic)",
		category: "subscription",
	});
	assert.deepEqual(cleanMerchant("OPENAI *CHATGPT SUBSCR"), {
		merchantName: "ChatGPT (OpenAI)",
		category: "subscription",
	});
});
