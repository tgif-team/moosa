import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_LOOKUP, NO_REFS } from "../../src/lib/moosa/ask";
import { clampRange, runLookup } from "../../src/lib/moosa/lookup";
import type { PurchaseRow } from "../../src/lib/moosa/purchases";

const today = "2026-12-06";
const at = new Date("2026-12-06T10:00:00Z");

const row = (over: Partial<PurchaseRow>): PurchaseRow => ({
	id: "a",
	merchantRaw: "WOLT",
	merchantName: "Wolt",
	category: "delivery",
	amount: "4890.00",
	currency: "HUF",
	occurredAt: new Date("2026-11-20T19:20:00+01:00"),
	dateOnly: false,
	fixedCost: false,
	...over,
});

test("a range is always usable", () => {
	assert.deepEqual(clampRange("2026-11-01", "2026-11-30", today), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(clampRange(null, null, today), {
		from: "2026-11-07",
		to: "2026-12-06",
	});
	assert.deepEqual(clampRange("2026-11-30", "2026-11-01", today), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(clampRange("2026-12-01", "2027-01-01", today), {
		from: "2026-12-01",
		to: "2026-12-06",
	});
	assert.deepEqual(clampRange("last month", "soon", today), {
		from: "2026-11-07",
		to: "2026-12-06",
	});
	assert.deepEqual(clampRange("2026-01-01", "2026-12-06", today), {
		from: "2026-11-06",
		to: "2026-12-06",
	});
	assert.deepEqual(clampRange("2026-01-01", "2026-02-01", today), {
		from: "2026-09-05",
		to: "2026-09-05",
	});
});

test("purchases are counted and summed in code", async () => {
	const rows = [
		row({ id: "a", amount: "5680.00" }),
		row({ id: "b", amount: "6800.00" }),
		row({
			id: "c",
			category: "groceries",
			merchantName: "Lidl",
			amount: "900.00",
		}),
		row({ id: "rent", fixedCost: true }),
	];
	const found = await runLookup(
		"u1",
		{
			what: "purchases",
			from: "2026-11-01",
			to: "2026-11-30",
			merchant: null,
			category: "delivery",
		},
		at,
		NO_REFS,
		{ purchases: async () => rows },
	);
	assert.equal(found.count, 2);
	assert.equal(found.total, "12480.00");
	const byShop = await runLookup(
		"u1",
		{
			what: "purchases",
			from: null,
			to: null,
			merchant: "lidl",
			category: "nonsense",
		},
		at,
		NO_REFS,
		{ purchases: async () => rows },
	);
	assert.equal(byShop.count, 1);
	const none = await runLookup(
		"u1",
		{
			what: "purchases",
			from: null,
			to: null,
			merchant: null,
			category: null,
		},
		at,
		NO_REFS,
		{
			purchases: async () => {
				throw new Error("db");
			},
		},
	);
	assert.deepEqual(none, { what: "purchases", count: 0 });
});

test("a day must be a past day inside four weeks", async () => {
	const day = async () => ({ score: 44 });
	assert.equal(
		(
			await runLookup(
				"u1",
				{ ...NO_LOOKUP, what: "day", from: "2026-12-01" },
				at,
				NO_REFS,
				{ day, purchases: async () => [] },
			)
		).day,
		"Tuesday",
	);
	for (const from of ["2026-12-06", "2026-10-01", null, "tuesday"])
		assert.deepEqual(
			await runLookup("u1", { ...NO_LOOKUP, what: "day", from }, at, NO_REFS, {
				day,
				purchases: async () => [],
			}),
			{ what: "day", count: 0 },
		);
});

test("a looked-up row keeps its ref when it is in the window", async () => {
	const refs = {
		...NO_REFS,
		purchases: new Map([["p3", { id: "a", title: "t" }]]),
	};
	const found = await runLookup(
		"u1",
		{ ...NO_LOOKUP, what: "purchases" },
		at,
		refs,
		{ purchases: async () => [row({ id: "a" }), row({ id: "z" })] },
	);
	const rows = found.rows as { ref?: string }[];
	assert.equal(rows[0].ref ?? rows[1].ref, "p3");
	assert.equal(rows.filter((r) => r.ref).length, 1);
});

test("pauses are newest first and bounded", async () => {
	const pauses = Array.from({ length: 15 }, (_, i) => ({
		at: "2026-12-05T10:00:00Z",
		site: `s${i}`,
		decision: null,
		reason: null,
	}));
	const found = await runLookup(
		"u1",
		{ ...NO_LOOKUP, what: "pauses" },
		at,
		NO_REFS,
		{ pauses: async () => pauses },
	);
	assert.equal(found.count, 10);
});
