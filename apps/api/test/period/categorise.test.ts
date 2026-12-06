import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type AskModel,
	categoryByWords,
	sortShops,
} from "../../src/lib/period/categorise";

test("shop words give a category", () => {
	const cases: [string, string][] = [
		["Gozsdu Bar", "bars"],
		["Foodpanda", "delivery"],
		["IKEA", "shopping"],
		["Zara", "shopping"],
		["Decathlon", "shopping"],
		["Mediamarkt", "shopping"],
		["Espresso Embassy", "coffee"],
		["Instant-Fogas", "bars"],
		["Lidl", "groceries"],
	];
	for (const [name, category] of cases)
		assert.equal(categoryByWords(name), category, name);
	assert.equal(categoryByWords("Xyzzy Plugh"), null);
});

const never: AskModel = async () => {
	throw new Error("the model must not be asked");
};

test("a person-like name with no shop words never reaches the model", async () => {
	const asked: string[] = [];
	const out = await sortShops(
		[{ key: "nagyanna", name: "Nagy Anna" }],
		async (n) => {
			asked.push(n);
			return { category: "shopping", confidence: 0.9 };
		},
	);
	assert.equal(out.size, 0);
	assert.deepEqual(asked, []);
	// With shop words, a person-like name still sorts by words.
	const words = await sortShops(
		[{ key: "ee", name: "Espresso Embassy" }],
		never,
	);
	assert.equal(words.get("ee"), "coffee");
});

test("the model fills in unknown shops only when it is sure", async () => {
	const ask: AskModel = async (name) =>
		({
			"Kek Dobozka Kft": { category: "shopping", confidence: 0.9 },
			"Vajda Muhely Kft": { category: "shopping", confidence: 0.3 },
			"Furcsa Hely Kft": { category: "other", confidence: 0.99 },
			"Bad Hely Kft": { category: "not_a_category", confidence: 0.99 },
		})[name] ?? null;
	const out = await sortShops(
		[
			{ key: "a", name: "Kek Dobozka Kft" },
			{ key: "b", name: "Vajda Muhely Kft" },
			{ key: "c", name: "Furcsa Hely Kft" },
			{ key: "d", name: "Bad Hely Kft" },
			{ key: "e", name: "Lidl" },
		],
		ask,
	);
	assert.deepEqual(
		[...out],
		[
			["e", "groceries"],
			["a", "shopping"],
		],
	);
});

test("a model that throws is ignored", async () => {
	const out = await sortShops(
		[
			{ key: "a", name: "Kek Dobozka Kft" },
			{ key: "e", name: "Lidl" },
		],
		never,
	);
	assert.deepEqual([...out], [["e", "groceries"]]);
});

test("a model past the time budget leaves only the words results", async () => {
	const slow: AskModel = () =>
		new Promise((resolve) =>
			setTimeout(() => resolve({ category: "shopping", confidence: 0.9 }), 500),
		);
	const started = Date.now();
	const out = await sortShops(
		[
			{ key: "a", name: "Kek Dobozka Kft" },
			{ key: "e", name: "Lidl" },
		],
		slow,
		30,
	);
	assert.ok(Date.now() - started < 400);
	assert.deepEqual([...out], [["e", "groceries"]]);
});

test("at most 12 unknown shops go to the model", async () => {
	let calls = 0;
	const ask: AskModel = async () => {
		calls++;
		return null;
	};
	await sortShops(
		Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, name: `Qzx${i}` })),
		ask,
	);
	assert.equal(calls, 12);
});

test("Bolt the ride app is transport; a shop called a bolt is not (#317)", () => {
	assert.equal(categoryByWords("Bolt"), "transport");
	assert.equal(categoryByWords("BOLT.EU/O/2512061234"), "transport");
	assert.equal(categoryByWords("Bolt Operations OU"), "transport");
	assert.equal(categoryByWords("Bolt Food"), "delivery");
	assert.equal(categoryByWords("Okos Bolt Kft"), null);
	assert.equal(categoryByWords("Sarki Bolt"), null);
});
