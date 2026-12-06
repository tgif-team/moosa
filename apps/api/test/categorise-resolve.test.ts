import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveStored } from "../src/lib/categorise/resolve";

test("a brand wins without any shared answer", () => {
	assert.deepEqual(
		resolveStored(
			{ merchantName: "Biotech Usa Mammut", merchantRaw: "BIOTECH USA MAMMUT" },
			new Map(),
		),
		{ category: "fitness", why: "Known shop" },
	);
});

test("a shared answer is used when it is not null", () => {
	const row = { merchantName: "Kis Pipa", merchantRaw: "KIS PIPA" };
	assert.deepEqual(resolveStored(row, new Map([["kispipa", "restaurant"]])), {
		category: "restaurant",
		why: "Known shop",
	});
	assert.equal(resolveStored(row, new Map([["kispipa", null]])), null);
});

test("a person whose name contains a brand is not a brand hit", () => {
	assert.equal(
		resolveStored(
			{ merchantName: "Gaspar Anna", merchantRaw: "GASPAR ANNA" },
			new Map(),
		),
		null,
	);
});
