import assert from "node:assert/strict";
import { test } from "node:test";
import { rangeFromWords, rangeWords } from "../../src/lib/moosa/lookup";

// Sunday 6 December 2026.
const T = "2026-12-06";
const r = (q: string, today = T) => rangeFromWords(q, today);

test("an exact range in words means those days, not the month", () => {
	assert.deepEqual(r("explain 3\u20139 november"), {
		from: "2026-11-03",
		to: "2026-11-09",
	});
	assert.deepEqual(r("explain 3-9 november"), {
		from: "2026-11-03",
		to: "2026-11-09",
	});
	assert.deepEqual(r("explain 3 \u2013 9 november"), {
		from: "2026-11-03",
		to: "2026-11-09",
	});
});

test("1\u201330 November is the whole month", () => {
	assert.deepEqual(r("explain 1\u201330 november"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
});

test("a range across two months", () => {
	assert.deepEqual(r("explain 28 october \u2013 3 november"), {
		from: "2026-10-28",
		to: "2026-11-03",
	});
	assert.deepEqual(r("explain 28 october - 3 november"), {
		from: "2026-10-28",
		to: "2026-11-03",
	});
});

test("a range across New Year puts the start in the year before", () => {
	assert.deepEqual(r("explain 28 december \u2013 3 january", "2027-01-10"), {
		from: "2026-12-28",
		to: "2027-01-03",
	});
});

test("a single day", () => {
	assert.deepEqual(r("explain 4 december"), {
		from: "2026-12-04",
		to: "2026-12-04",
	});
	assert.deepEqual(r("explain 6 december"), {
		from: "2026-12-06",
		to: "2026-12-06",
	});
});

test("a day later than today is last year's", () => {
	assert.deepEqual(r("explain 9 december"), {
		from: "2025-12-09",
		to: "2025-12-09",
	});
	assert.deepEqual(r("explain 20 december \u2013 24 december"), {
		from: "2025-12-20",
		to: "2025-12-24",
	});
});

test("an impossible day falls back to the month, never a date that does not exist", () => {
	assert.deepEqual(r("explain 31 february"), {
		from: "2026-02-01",
		to: "2026-02-28",
	});
	assert.deepEqual(r("explain 0 november"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(r("explain 32 november"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	// 31 September does not exist either, nor 31–30 September.
	assert.deepEqual(r("explain 31 september"), {
		from: "2026-09-01",
		to: "2026-09-30",
	});
});

test("every label rangeWords writes reads back to the same days", () => {
	for (const [from, to] of [
		["2026-11-01", "2026-11-30"],
		["2026-11-03", "2026-11-09"],
		["2026-10-28", "2026-11-03"],
		["2026-12-04", "2026-12-04"],
		["2026-02-01", "2026-02-28"],
	] as const)
		assert.deepEqual(
			r(`explain ${rangeWords(from, to)}`.toLowerCase()),
			{ from, to },
			rangeWords(from, to),
		);
});

test("the older ways of naming a range still work", () => {
	assert.deepEqual(r("what did I spend last month"), {
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.deepEqual(r("coffee in may"), {
		from: "2026-05-01",
		to: "2026-05-31",
	});
	assert.deepEqual(r("this month"), { from: "2026-12-01", to: "2026-12-06" });
	assert.deepEqual(r("in the last 10 days"), {
		from: "2026-11-27",
		to: "2026-12-06",
	});
	assert.equal(r("may I see my purchases"), null);
	assert.equal(r("how much on coffee"), null);
});
