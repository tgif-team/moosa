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
