import assert from "node:assert/strict";
import { test } from "node:test";
import { type Pattern, sourceGiftsResponseSchema } from "@moosa/shared";
import {
	giftLine,
	patternsFrom,
	type SourceCounts,
	sourceGifts,
} from "../../src/lib/days/gifts";

const counts = (over: Partial<SourceCounts> = {}): SourceCounts => ({
	source: "calendar",
	items: 12,
	from: "2026-11-01",
	to: "2026-12-04",
	historyDays: 30,
	...over,
});

test("giftLine: nothing from the source yet", () => {
	assert.equal(
		giftLine(counts({ items: 0 }), 0, 0, false),
		"Nothing from it yet.",
	);
	assert.equal(
		giftLine(counts({ items: 0, source: "workouts" }), 0, 0, false),
		"No training days yet. With a gym membership, tap Trained today on Today after a session.",
	);
	// Even with patterns elsewhere, no items says no items.
	assert.equal(
		giftLine(counts({ items: 0, source: "bank" }), 2, 0, false),
		"Nothing from it yet.",
	);
});

test("giftLine: what was found, singular and plural", () => {
	assert.equal(
		giftLine(counts({ items: 1 }), 1, 0, false),
		"1 event. Moosa found 1 pattern with it.",
	);
	assert.equal(
		giftLine(counts(), 2, 1, false),
		"12 events. Moosa found 2 patterns and 1 comparison with it.",
	);
	assert.equal(
		giftLine(counts({ source: "calendar" }), 0, 2, false),
		"12 events. Moosa found 2 comparisons with it.",
	);
	assert.equal(
		giftLine(counts({ source: "workouts", items: 4 }), 1, 0, false),
		"4 workouts. Moosa found 1 pattern with it.",
	);
	assert.equal(
		giftLine(counts({ source: "statement", items: 1 }), 1, 0, true),
		"1 purchase. Moosa found 1 pattern with it.",
	);
});

test("giftLine: still learning says how many more days", () => {
	assert.equal(
		giftLine(counts({ historyDays: 10 }), 0, 0, false),
		"12 events. Moosa needs about 11 more days of purchases before it can compare your days.",
	);
	assert.equal(
		giftLine(counts({ historyDays: 20 }), 0, 0, false),
		"12 events. Moosa needs about 1 more day of purchases before it can compare your days.",
	);
	// The detector says learning even with enough days: at least one more.
	assert.equal(
		giftLine(counts({ historyDays: 40 }), 0, 0, true),
		"12 events. Moosa needs about 1 more day of purchases before it can compare your days.",
	);
});

test("giftLine: nothing stood out, calendar differs from the others", () => {
	assert.equal(
		giftLine(counts(), 0, 0, false),
		"12 events. Nothing stood out yet: your money looks the same on busy and free days so far.",
	);
	assert.equal(
		giftLine(counts({ source: "workouts", items: 3 }), 0, 0, false),
		"3 workouts. Nothing stood out with it yet.",
	);
	assert.equal(
		giftLine(counts({ source: "bank", items: 80 }), 0, 0, false),
		"80 purchases. Nothing stood out with it yet.",
	);
});

const pattern = (
	id: string,
	uses: ("calendar" | "workouts")[],
	sources: string[] = [],
): Pattern =>
	({
		id,
		uses,
		evidence: [
			{
				date: "2026-12-01",
				transactions: sources.map((source) => ({ source })),
			},
		],
	}) as unknown as Pattern;

const mine = (source: Parameters<typeof patternsFrom>[0], ps: Pattern[]) =>
	patternsFrom(source, ps).map((p) => p.id);

test("patternsFrom: calendar and workouts by `uses`", () => {
	const ps = [
		pattern("a", ["calendar"], ["bank"]),
		pattern("b", ["workouts"], ["bank"]),
		pattern("c", [], ["bank"]),
		pattern("d", ["calendar", "workouts"]),
	];
	assert.deepEqual(mine("calendar", ps), ["a", "d"]);
	assert.deepEqual(mine("workouts", ps), ["b", "d"]);
});

test("patternsFrom: bank and statement by the evidence's transaction source", () => {
	const ps = [
		pattern("a", [], ["bank"]),
		pattern("b", [], ["import"]),
		pattern("c", [], ["bank", "import"]),
		pattern("d", [], ["seed"]),
	];
	assert.deepEqual(mine("bank", ps), ["a", "c"]);
	assert.deepEqual(mine("statement", ps), ["b", "c"]);
});

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

test("sourceGifts: one row per source, comparisons only on the calendar", () => {
	const ps = [pattern(A, ["calendar"], ["bank"]), pattern(B, [], ["bank"])];
	const out = sourceGifts({
		counts: [
			counts({ source: "calendar" }),
			counts({ source: "workouts", items: 0, from: null, to: null }),
			counts({ source: "bank", items: 50 }),
			counts({ source: "statement", items: 0, from: null, to: null }),
		],
		patterns: ps,
		comparisons: 2,
		learning: false,
		title: (p) => `title ${p.id}`,
	});
	assert.deepEqual(
		out.map((s) => [s.source, s.items, s.comparisons, s.patterns]),
		[
			["calendar", 12, 2, [{ id: A, title: `title ${A}` }]],
			["workouts", 0, 0, []],
			[
				"bank",
				50,
				0,
				[
					{ id: A, title: `title ${A}` },
					{ id: B, title: `title ${B}` },
				],
			],
			["statement", 0, 0, []],
		],
	);
	assert.equal(
		out[0]?.line,
		"12 events. Moosa found 1 pattern and 2 comparisons with it.",
	);
	assert.equal(out[1]?.from, null);
	assert.deepEqual(sourceGiftsResponseSchema.parse({ sources: out }), {
		sources: out,
	});
});
