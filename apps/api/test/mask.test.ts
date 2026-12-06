import assert from "node:assert/strict";
import { test } from "node:test";
import { maskSwears } from "../src/lib/mask";

test("the swear mask leaves real names alone", () => {
	for (const s of [
		"Shiitake Ramen",
		"Shitake Bistro",
		"Scunthorpe Fish",
		"Ételrendelés a Wolt-on",
		"CORVINUS MENZA",
		"Why was yesterday red?",
	])
		assert.equal(maskSwears(s), s);
});

test("the swear mask stars out the words", () => {
	assert.equal(maskSwears("this is shit"), "this is ****");
	assert.equal(maskSwears("FUCK"), "****");
});

test("#199: a person payment set to transfer stays masked", async () => {
	const { maskPeople } = await import("../src/lib/money/store");
	const row = (name: string) => ({
		source: "bank",
		category: "transfer",
		merchantName: name,
		merchantRaw: name,
	});
	assert.equal(
		maskPeople([row("Kiss Márton")], new Map())[0]?.merchantName,
		"a friend",
	);
	assert.equal(
		maskPeople([row("ODDSHOP KFT")], new Map())[0]?.merchantName,
		"ODDSHOP KFT",
	);
	assert.equal(
		maskPeople([row("Márton")], new Map())[0]?.merchantName,
		"Bank transfer",
	);
});
