import assert from "node:assert/strict";
import { test } from "node:test";
import type { TodayResponse } from "@moosa/shared";
import {
	gapLine,
	listWords,
	movedRows,
	partPoints,
	purchaseTitle,
	roundToTotal,
	satOutLine,
	signed,
	startDue,
	startSteps,
	todayMoves,
} from "../lib/daily-start.ts";

type Contributor = TodayResponse["contributors"][number];
type Item = TodayResponse["timeline"][number];

const part = (
	key: Contributor["key"],
	value: number | null,
	weight: number,
	transactionIds: string[] = [],
): Contributor =>
	({
		key,
		value,
		weight,
		reason: `${key} reason`,
		transactionIds,
	}) as Contributor;

const item = (id: string, name: string, amount: string): Item =>
	({
		id,
		merchantName: name,
		merchantRaw: name.toUpperCase(),
		money: { amount, currency: "HUF" },
		occurredAt: "2026-12-05T21:40:00.000Z",
		context: { timeOfDay: "night" },
	}) as unknown as Item;

const review = (
	score: number | null,
	contributors: Contributor[],
	timeline: Item[] = [],
): TodayResponse =>
	({ score, contributors, timeline }) as unknown as TodayResponse;

test("the flow opens once a day, only when yesterday has loaded and the phone has answered", () => {
	const today = "2026-12-06";
	assert.equal(startDue({ done: null, today, ready: true }), true);
	assert.equal(startDue({ done: "2026-12-05", today, ready: true }), true);
	assert.equal(startDue({ done: today, today, ready: true }), false);
	assert.equal(startDue({ done: undefined, today, ready: true }), false);
	assert.equal(startDue({ done: null, today, ready: false }), false);
});

test("the fill step is left out when there is nothing to fill in", () => {
	assert.deepEqual(startSteps({ questions: 2, checkedIn: true }), [
		"yesterday",
		"fill",
		"today",
	]);
	assert.deepEqual(startSteps({ questions: 0, checkedIn: false }), [
		"yesterday",
		"fill",
		"today",
	]);
	assert.deepEqual(startSteps({ questions: 0, checkedIn: true }), [
		"yesterday",
		"today",
	]);
});

test("rounding keeps the total", () => {
	assert.deepEqual(roundToTotal([-11.4, -6.3, 3.2], -15), [-12, -6, 3]);
	const r = roundToTotal([1.5, 1.5, 1.5], 4);
	assert.equal(
		r.reduce((s, v) => s + v, 0),
		4,
	);
});

test("the parts' points add up to the gap from the typical day", () => {
	const parts = [
		part("goals", 20, 0.4),
		part("spending_rhythm", 40, 0.25),
		part("conscious_choices", 75, 0.2),
		part("day_fit", null, 0.15),
	];
	const points = partPoints(parts, 35);
	assert.equal(
		points.reduce((s, p) => s + p.points, 0),
		-25,
	);
	assert.ok((points.find((p) => p.key === "goals")?.points ?? 0) < 0);
	assert.ok(
		(points.find((p) => p.key === "conscious_choices")?.points ?? 0) > 0,
	);
	assert.equal(
		points.find((p) => p.key === "day_fit"),
		undefined,
		"a part that sat out has no points",
	);
});

test("pulls pointing against the gap are shown as they are, not flipped", () => {
	// The calibration lifted a below-typical mix above 60.
	const points = partPoints([part("goals", 50, 1)], 64);
	assert.deepEqual(points, [{ key: "goals", points: -10 }]);
});

test("nothing counted means no points and no rows", () => {
	const parts = [part("goals", null, 0.4), part("day_fit", null, 0.15)];
	assert.deepEqual(partPoints(parts, 60), []);
	assert.deepEqual(movedRows(review(60, parts)), []);
	assert.equal(gapLine(60, false), "Nothing moved it: 60 is your typical day.");
});

test("each moved row is led by its biggest purchase, biggest mover first", () => {
	const wolt = item("t1", "Wolt", "6220.00");
	const lidl = item("t2", "Lidl", "4310.00");
	const bk = item("t3", "Burger King", "2100.00");
	const rows = movedRows(
		review(
			35,
			[
				part("goals", 10, 0.4, ["t3", "t1"]),
				part("conscious_choices", 80, 0.2, ["t2"]),
				part("day_fit", null, 0.15),
			],
			[wolt, lidl, bk],
		),
	);
	assert.equal(rows.length, 2);
	assert.equal(rows[0].key, "goals");
	assert.equal(rows[0].title, "Wolt and 1 more");
	assert.equal(rows[0].transactionId, "t1");
	assert.deepEqual(rows[0].amount, { amount: "8320", currency: "HUF" });
	assert.ok(rows[0].points < 0);
	assert.equal(rows[1].title.startsWith("Lidl, "), true);
	assert.ok(rows[1].points > 0);
	assert.equal(
		rows.reduce((s, r) => s + r.points, 0),
		-25,
	);
});

test("a part without purchases is named by itself", () => {
	const rows = movedRows(review(50, [part("spending_rhythm", 20, 0.25)]));
	assert.equal(rows[0].title, "Spending rhythm");
	assert.equal(rows[0].amount, null);
	assert.equal(rows[0].transactionId, null);
});

test("a purchase's title carries its time only when the time is known", () => {
	const known = item("a", "Wolt", "1.00");
	assert.match(purchaseTitle(known, 1), /^Wolt, \d{2}:\d{2}$/);
	const unknown = {
		...known,
		context: { ...known.context, timeOfDay: null },
	} as Item;
	assert.equal(purchaseTitle(unknown, 1), "Wolt");
});

test("points use a real minus sign", () => {
	assert.equal(signed(3), "+3");
	assert.equal(signed(-11), "−11");
});

test("parts that sat out fold into one quiet line", () => {
	assert.equal(
		satOutLine([part("goals", 40, 0.4), part("day_fit", null, 0.15)]),
		"Didn't count this time: day fit.",
	);
	assert.equal(
		satOutLine([
			part("goals", null, 0.4),
			part("spending_rhythm", null, 0.25),
			part("day_fit", null, 0.15),
		]),
		"Not counted yet: goals, spending rhythm and day fit.",
	);
	assert.equal(satOutLine([part("goals", 40, 0.4)]), null);
	assert.equal(listWords(["a", "b"]), "a and b");
});

test("the gap line says how far from the typical day", () => {
	assert.equal(gapLine(38, true), "22 below your typical day.");
	assert.equal(gapLine(72, true), "12 above your typical day.");
	assert.equal(gapLine(60, true), "Right on your typical day, 60.");
});

test("today's moves: Moosa's step, then the goal's room, at most two", () => {
	const moves = todayMoves({
		tip: "give food delivery a day off.",
		room: { label: "Food delivery", amount: "0 Ft" },
		safe: { amount: "4 200 Ft", until: "until payday" },
		counted: true,
		hasGoals: true,
		toSort: 3,
	});
	assert.deepEqual(
		moves.map((m) => m.title),
		["Give food delivery a day off.", "0 Ft of food delivery room today"],
	);
});

test("without a goal's room, safe to spend stands in", () => {
	const moves = todayMoves({
		tip: null,
		room: null,
		safe: { amount: "4 200 Ft", until: "until payday" },
		counted: true,
		hasGoals: true,
		toSort: 0,
	});
	assert.equal(moves.length, 1);
	assert.equal(moves[0].title, "Stay under 4 200 Ft today");
});

test("a day where nothing counted offers ways to make today count", () => {
	const moves = todayMoves({
		tip: null,
		room: null,
		safe: null,
		counted: false,
		hasGoals: false,
		toSort: 3,
	});
	assert.deepEqual(
		moves.map((m) => [m.title, m.href]),
		[
			["Set a goal", "/goals"],
			["3 purchases to sort", "/questions"],
		],
	);
});

test("one purchase moving two parts is one row, its points added", () => {
	const wolt = item("t1", "Wolt", "6220.00");
	const rows = movedRows(
		review(
			34,
			[
				part("goals", 0, 0.4, ["t1"]),
				part("conscious_choices", 30, 0.2, ["t1"]),
			],
			[wolt],
		),
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].key, "goals");
	assert.equal(rows[0].points, -26);
});

test("a part spread over several purchases stays its own row", () => {
	const wolt = item("t1", "Wolt", "6220.00");
	const kfc = item("t2", "KFC", "2000.00");
	const rows = movedRows(
		review(
			34,
			[
				part("goals", 0, 0.4, ["t1"]),
				part("spending_rhythm", 40, 0.25, ["t1", "t2"]),
			],
			[wolt, kfc],
		),
	);
	assert.equal(rows.length, 2);
	assert.equal(rows[1].title, "Wolt and 1 more");
});
