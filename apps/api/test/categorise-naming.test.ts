import assert from "node:assert/strict";
import { test } from "node:test";
import { askNames, NAMES_PER_CALL } from "../src/lib/categorise/naming";
import type { StructuredClient } from "../src/lib/llm-seam";

type Item = { key: string; name: string; kind: string; person: boolean };

const fake = (answer: (keys: string[]) => Item[]) => {
	const calls: string[][] = [];
	const client = (async (opts: { input: Record<string, unknown> }) => {
		const keys = (opts.input.items as { key: string }[]).map((i) => i.key);
		calls.push(keys);
		return { items: answer(keys) };
	}) as unknown as StructuredClient;
	return { calls, client };
};

test("one call per chunk of at most 40 shops", async () => {
	const items = Array.from({ length: 41 }, (_, i) => ({
		key: `k${i}`,
		raw: `SHOP ${i}`,
	}));
	const { calls, client } = fake((keys) =>
		keys.map((key) => ({ key, name: "Shop", kind: "Shops", person: false })),
	);
	const out = await askNames(items, { client, isLive: () => true });
	assert.equal(NAMES_PER_CALL, 40);
	assert.equal(calls.length, 2);
	assert.equal(calls[0]?.length, 40);
	assert.equal(out.size, 41);
});

test("long numbers, unknown keys and people are cleaned out", async () => {
	const { client } = fake(() => [
		{ key: "x", name: "Card 1234567", kind: " Shops ", person: false },
		{ key: "y", name: "Anna", kind: "Friends", person: true },
		{ key: "z", name: "Ghost", kind: "Ghosts", person: false },
		{ key: "w", name: "  Biotech USA ", kind: "", person: false },
	]);
	const out = await askNames(
		[
			{ key: "x", raw: "CARD 1234567" },
			{ key: "y", raw: "SOMEONE" },
			{ key: "w", raw: "BIOTECH USA MAMMUT" },
		],
		{ client, isLive: () => true },
	);
	assert.deepEqual(out.get("x"), { name: null, kind: "Shops", person: false });
	assert.deepEqual(out.get("y"), { name: null, kind: null, person: true });
	assert.deepEqual(out.get("w"), {
		name: "Biotech USA",
		kind: null,
		person: false,
	});
	assert.equal(out.has("z"), false);
});

test("nothing is sent when the AI is not live", async () => {
	const { calls, client } = fake(() => []);
	const out = await askNames([{ key: "x", raw: "SHOP" }], {
		client,
		isLive: () => false,
	});
	assert.equal(out.size, 0);
	assert.equal(calls.length, 0);
});
