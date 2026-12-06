import assert from "node:assert/strict";
import { test } from "node:test";
import {
	againstWords,
	barSpans,
	comparableSpans,
	quantile,
	shiftMonths,
	spread,
	weeksBefore,
	within,
} from "../../src/lib/period/dates";

const ancient = "2020-01-01";

test("shiftMonths keeps the day, clips the 31st, wraps the year", () => {
	assert.equal(shiftMonths("2026-12-06", 1), "2026-11-06");
	assert.equal(shiftMonths("2026-03-31", 1), "2026-02-28");
	assert.equal(shiftMonths("2024-03-31", 1), "2024-02-29");
	assert.equal(shiftMonths("2026-12-31", 1), "2026-11-30");
	assert.equal(shiftMonths("2026-01-15", 1), "2025-12-15");
	assert.equal(shiftMonths("2026-01-31", 2), "2025-11-30");
	assert.equal(shiftMonths("2026-12-15", 12), "2025-12-15");
	assert.equal(shiftMonths("2026-12-15", 0), "2026-12-15");
});

test("a day is compared with the same weekday, eight weeks back", () => {
	const spans = comparableSpans("2026-12-06", "2026-12-06", "day", ancient);
	assert.equal(spans.length, 8);
	assert.deepEqual(spans[0], { from: "2026-11-29", to: "2026-11-29" });
	assert.deepEqual(spans[7], { from: "2026-10-11", to: "2026-10-11" });
});

test("a week is compared with the weeks before it, newest first", () => {
	const spans = comparableSpans("2026-11-30", "2026-12-06", "week", ancient);
	assert.equal(spans.length, 8);
	assert.deepEqual(spans[0], { from: "2026-11-23", to: "2026-11-29" });
	assert.deepEqual(spans[1], { from: "2026-11-16", to: "2026-11-22" });
});

test("a partly gone month meets the same days of earlier months", () => {
	assert.deepEqual(
		comparableSpans("2026-12-01", "2026-12-06", "month", ancient),
		[
			{ from: "2026-11-01", to: "2026-11-06" },
			{ from: "2026-10-01", to: "2026-10-06" },
			{ from: "2026-09-01", to: "2026-09-06" },
		],
	);
});

test("a whole month meets whole months", () => {
	assert.deepEqual(
		comparableSpans("2026-11-01", "2026-11-30", "month", ancient),
		[
			{ from: "2026-10-01", to: "2026-10-31" },
			{ from: "2026-09-01", to: "2026-09-30" },
			{ from: "2026-08-01", to: "2026-08-31" },
		],
	);
});

test("a short earlier month is not stretched past its end", () => {
	// 1–30 January against February: the earlier stretch ends on the 28th.
	const spans = comparableSpans("2026-03-01", "2026-03-30", "month", ancient);
	assert.deepEqual(spans[0], { from: "2026-02-01", to: "2026-02-28" });
});

test("a custom range meets the stretches just before it", () => {
	const spans = comparableSpans("2026-11-20", "2026-11-29", "custom", ancient);
	assert.equal(spans.length, 4);
	assert.deepEqual(spans[0], { from: "2026-11-10", to: "2026-11-19" });
	assert.deepEqual(spans[3], { from: "2026-10-11", to: "2026-10-20" });
});

test("a custom range over 92 days has no usual", () => {
	assert.deepEqual(
		comparableSpans("2026-06-01", "2026-12-01", "custom", ancient),
		[],
	);
	// 1 September to 1 December is exactly 92 days: still has a usual.
	assert.equal(
		comparableSpans("2026-09-01", "2026-12-01", "custom", ancient).length,
		4,
	);
	assert.equal(
		comparableSpans("2026-08-31", "2026-12-01", "custom", ancient).length,
		0,
	);
});

test("nothing before the first purchase counts, and no data means none", () => {
	assert.deepEqual(
		comparableSpans("2026-12-06", "2026-12-06", "day", null),
		[],
	);
	const spans = comparableSpans(
		"2026-12-06",
		"2026-12-06",
		"day",
		"2026-11-20",
	);
	assert.deepEqual(
		spans.map((s) => s.from),
		["2026-11-29", "2026-11-22"],
	);
	// A stretch that starts before the data does is left out whole.
	assert.equal(
		comparableSpans("2026-12-01", "2026-12-06", "month", "2026-11-02").length,
		0,
	);
});

test("weeksBefore: whole weeks ending the day before, newest first", () => {
	const w = weeksBefore("2026-12-01", ancient);
	assert.equal(w.length, 8);
	assert.deepEqual(w[0], { from: "2026-11-24", to: "2026-11-30" });
	assert.deepEqual(w[1], { from: "2026-11-17", to: "2026-11-23" });
	assert.equal(weeksBefore("2026-12-01", null).length, 0);
	assert.equal(weeksBefore("2026-12-01", "2026-11-10").length, 3);
});

test("againstWords names what the usual is made of", () => {
	assert.equal(
		againstWords("day", "periods", 8, "2026-12-06"),
		"your last 8 Sundays",
	);
	assert.equal(
		againstWords("week", "periods", 8, "2026-11-30"),
		"your last 8 weeks",
	);
	assert.equal(
		againstWords("month", "periods", 3, "2026-12-01"),
		"your last 3 months",
	);
	assert.equal(
		againstWords("custom", "periods", 4, "2026-12-01"),
		"the 4 stretches before",
	);
	assert.equal(
		againstWords("month", "weeks", 4, "2026-12-01"),
		"your last 4 weeks",
	);
});

test("barSpans: up to 7 days are weekday letters", () => {
	const { unit, spans } = barSpans("2026-12-01", "2026-12-07");
	assert.equal(unit, "day");
	assert.deepEqual(
		spans.map((s) => s.label),
		["T", "W", "T", "F", "S", "S", "M"],
	);
	assert.deepEqual(spans[0], {
		from: "2026-12-01",
		to: "2026-12-01",
		label: "T",
	});
	assert.equal(barSpans("2026-12-06", "2026-12-06").spans.length, 1);
});

test("barSpans: 8 to 31 days are day numbers", () => {
	const eight = barSpans("2026-12-01", "2026-12-08");
	assert.equal(eight.unit, "day");
	assert.deepEqual(
		eight.spans.map((s) => s.label),
		["1", "2", "3", "4", "5", "6", "7", "8"],
	);
	const month = barSpans("2026-12-01", "2026-12-31");
	assert.equal(month.spans.length, 31);
	assert.equal(month.unit, "day");
	assert.equal(month.spans[30]?.label, "31");
});

test("barSpans: over 31 days are Monday weeks, cut to the period", () => {
	// Tuesday 3 November to Friday 4 December is 32 days.
	const { unit, spans } = barSpans("2026-11-03", "2026-12-04");
	assert.equal(unit, "week");
	assert.deepEqual(spans, [
		{ from: "2026-11-03", to: "2026-11-08", label: "3 Nov" },
		{ from: "2026-11-09", to: "2026-11-15", label: "9 Nov" },
		{ from: "2026-11-16", to: "2026-11-22", label: "16 Nov" },
		{ from: "2026-11-23", to: "2026-11-29", label: "23 Nov" },
		{ from: "2026-11-30", to: "2026-12-04", label: "30 Nov" },
	]);
});

test("barSpans: a week that starts on Monday is a whole week", () => {
	const { spans } = barSpans("2026-11-02", "2026-12-06");
	assert.equal(spans.length, 5);
	assert.deepEqual(spans[0], {
		from: "2026-11-02",
		to: "2026-11-08",
		label: "2 Nov",
	});
	assert.equal(spans[4]?.to, "2026-12-06");
});

test("quantile interpolates and survives empty or single lists", () => {
	assert.equal(quantile([], 0.5), 0);
	assert.equal(quantile([5], 0.25), 5);
	assert.equal(quantile([1, 2, 3, 4], 0.5), 2.5);
	assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
	assert.equal(quantile([1, 2, 3, 4], 0), 1);
	assert.equal(quantile([1, 2, 3, 4], 1), 4);
});

test("spread sorts first and gives the quartiles", () => {
	assert.deepEqual(spread([4, 1, 3, 2]), {
		low: 1.75,
		median: 2.5,
		high: 3.25,
	});
	assert.deepEqual(spread([]), { low: 0, median: 0, high: 0 });
});

test("within is inclusive at both ends", () => {
	const s = { from: "2026-12-01", to: "2026-12-03" };
	assert.ok(within("2026-12-01", s));
	assert.ok(within("2026-12-03", s));
	assert.ok(!within("2026-11-30", s));
	assert.ok(!within("2026-12-04", s));
});
