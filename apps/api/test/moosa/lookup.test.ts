import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_REFS } from "../../src/lib/moosa/ask";
import {
	clampRange,
	NO_LOOKUP,
	rangeFromWords,
	rangeWords,
	runLookup,
} from "../../src/lib/moosa/lookup";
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
			merchantRaw: "LIDL",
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
	assert.equal(rows[0].ref, "p3");
	assert.notEqual(rows[1].ref, "p3");
	assert.match(rows[1].ref ?? "", /^o\d+$/);
});

const D = "2026-12-05"; // a Saturday

test("rangeFromWords works dates out from the words", () => {
	const r = (q: string, t = D) => rangeFromWords(q, t);
	assert.deepEqual(r("what did I spend on delivery last month?"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(r("how much this month"), {
		from: "2026-12-01",
		to: "2026-12-05",
	});
	assert.deepEqual(r("spend last week"), {
		from: "2026-11-23",
		to: "2026-11-29",
	});
	assert.deepEqual(r("spend this week"), {
		from: "2026-11-30",
		to: "2026-12-05",
	});
	assert.deepEqual(r("in the last 10 days"), {
		from: "2026-11-26",
		to: "2026-12-05",
	});
	assert.deepEqual(r("what about yesterday"), {
		from: "2026-12-04",
		to: "2026-12-04",
	});
	assert.deepEqual(r("coffee in November"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(r("coffee in March"), {
		from: "2026-03-01",
		to: "2026-03-31",
	});
	assert.deepEqual(r("january"), { from: "2026-01-01", to: "2026-01-31" });
	assert.deepEqual(r("in December"), { from: "2026-12-01", to: "2026-12-05" });
	assert.deepEqual(r("last month", "2026-03-01"), {
		from: "2026-02-01",
		to: "2026-02-28",
	});
	assert.deepEqual(r("last month", "2026-01-15"), {
		from: "2025-12-01",
		to: "2025-12-31",
	});
});

test("rangeFromWords is null when the words name no range", () => {
	assert.equal(rangeFromWords("may I see my purchases", D), null);
	assert.equal(rangeFromWords("how much on coffee", D), null);
});

test("a month later in the year than today means last year's", () => {
	assert.deepEqual(rangeFromWords("in December", "2026-11-10"), {
		from: "2025-12-01",
		to: "2025-12-31",
	});
});

test("rangeWords reads a range the way a person says it", () => {
	assert.equal(rangeWords("2026-11-01", "2026-11-30"), "1\u201330 November");
	assert.equal(
		rangeWords("2026-10-28", "2026-11-03"),
		"28 October \u2013 3 November",
	);
	assert.equal(rangeWords("2026-12-04", "2026-12-04"), "4 December");
});

test("a purchases lookup says its range and settles older rows", async () => {
	const refs = {
		purchases: new Map<
			string,
			{ id: string; title: string; settled?: boolean }
		>([["p1", { id: "in", title: "t" }]]),
		goals: new Map(),
		patterns: new Map(),
	};
	const found = await runLookup(
		"u1",
		{
			what: "purchases",
			from: "2026-11-01",
			to: "2026-11-30",
			merchant: null,
			category: null,
		},
		at,
		refs,
		{
			purchases: async () => [
				row({ id: "in", occurredAt: new Date("2026-12-05T12:00:00+01:00") }),
				row({ id: "edge", occurredAt: new Date("2026-11-30T12:00:00+01:00") }),
				row({ id: "old", occurredAt: new Date("2026-11-29T12:00:00+01:00") }),
			],
		},
	);
	assert.equal(found.range, "1\u201330 November");
	const rows = found.rows as { ref: string }[];
	assert.equal(rows[0]?.ref, "p1");
	const edge = refs.purchases.get(rows[1]?.ref as string);
	const old = refs.purchases.get(rows[2]?.ref as string);
	assert.equal(edge?.id, "edge");
	assert.equal(edge?.settled, false);
	assert.equal(old?.id, "old");
	assert.equal(old?.settled, true);
	assert.equal(refs.purchases.get("p1")?.settled, undefined);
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

test("told words add up the purchases they are linked to, fixed costs included", async () => {
	const rows = [
		row({ id: "a", amount: "24000.00" }),
		row({ id: "b", amount: "24000.00" }),
		row({ id: "c", amount: "24000.00", fixedCost: true }),
	];
	const refs = {
		...NO_REFS,
		purchases: new Map(),
		told: new Map([
			[
				"w1",
				{
					words: "my half of the skiing trip",
					purchases: ["a", "b", "c"],
					moneyIn: [],
				},
			],
		]),
	};
	const found = await runLookup(
		"u1",
		{ ...NO_LOOKUP, what: "told", told: ["w1", "nope"] },
		at,
		refs,
		{ byIds: async () => rows, moneyIn: async () => [] },
	);
	assert.equal(found.count, 3);
	assert.equal(found.total, "72000.00");
	assert.equal(found.currency, "HUF");
	assert.equal(found.moneyIn, null);
	const none = await runLookup(
		"u1",
		{ ...NO_LOOKUP, what: "told", told: [] },
		at,
		refs,
		{ byIds: async () => rows, moneyIn: async () => [] },
	);
	assert.equal(none.count, 0);
});

test("told words with no purchase left, or a failing read, still answer", async () => {
	const refs = {
		...NO_REFS,
		purchases: new Map(),
		told: new Map([["w1", { words: "x", purchases: ["gone"], moneyIn: [] }]]),
	};
	const lookup = { ...NO_LOOKUP, what: "told" as const, told: ["w1"] };
	const empty = await runLookup("u1", lookup, at, refs, {
		byIds: async () => [],
		moneyIn: async () => [],
	});
	assert.equal(empty.count, 0);
	const broken = await runLookup("u1", lookup, at, refs, {
		byIds: async () => {
			throw new Error("db down");
		},
	});
	assert.equal(broken.count, 0);
});
