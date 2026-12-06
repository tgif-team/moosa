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
	const row = {
		merchantName: "Kis Pipa Bisztro",
		merchantRaw: "KIS PIPA BISZTRO",
	};
	assert.deepEqual(
		resolveStored(row, new Map([["kispipabisztro", "restaurant"]])),
		{ category: "restaurant", why: "Known shop" },
	);
	assert.equal(resolveStored(row, new Map([["kispipabisztro", null]])), null);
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

test("a shared answer never names a person", () => {
	assert.equal(
		resolveStored(
			{ merchantName: "Kovács Anna", merchantRaw: "Kovács Anna" },
			new Map([["kovacsanna", "restaurant"]]),
		),
		null,
	);
});

test("a row with no readable name takes no shared answer", () => {
	assert.equal(
		resolveStored(
			{ merchantName: null, merchantRaw: "***" },
			new Map([["unknown", "restaurant"]]),
		),
		null,
	);
});
