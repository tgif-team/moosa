import assert from "node:assert/strict";
import { test } from "node:test";
import {
	detectPatterns,
	lateDays,
	workoutEnds,
} from "../../src/lib/patterns/detect";
import { shiftDay } from "../../src/lib/patterns/similar";
import type {
	RawEvent,
	RawTransaction,
	RawWindow,
} from "../../src/lib/review/load";

// Saturday 5 December 2026 (UTC+1).
const NOW = new Date("2026-12-05T10:00:00+01:00");
const TODAY = "2026-12-05";
const ago = (back: number) => shiftDay(TODAY, -back);
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);
// Five cases, 5 days apart, so no weekday situation is a pattern.
const CASES = [1, 6, 11, 16, 21];

let n = 0;
const buy = (
	date: string,
	category: string,
	time: string,
	extra: Partial<RawTransaction> = {},
): RawTransaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount: "3000",
	currency: "HUF",
	merchantRaw: "SHOP",
	merchantName: null,
	category,
	occurredAt: at(date, time),
	source: "seed",
	locationType: null,
	...extra,
});

const lesson = (date: string, from: string, to: string): RawEvent => ({
	kind: "class",
	title: "Class",
	startsAt: at(date, from),
	endsAt: at(date, to),
});
const due = (date: string): RawEvent => ({
	kind: "deadline",
	title: "Due",
	startsAt: at(date, "23:59"),
	endsAt: at(date, "23:59"),
});

const window = (
	transactions: RawTransaction[],
	events: RawEvent[] = [],
	workouts: RawWindow["workouts"] = [],
): RawWindow => ({
	// Something on the first day, so that all 42 days are on record.
	transactions: [buy(ago(42), "other", "12:00"), ...transactions],
	events,
	workouts,
	goals: [],
	reflections: [],
});

const keys = (w: RawWindow) =>
	detectPatterns(w, NOW).patterns.map((p) => p.key);

// --- late_day ---

const lateWindow = (end: string, bought = CASES.slice(0, 4)) =>
	window(
		bought.map((b) => buy(ago(b), "delivery", "20:00")),
		CASES.map((b) => lesson(ago(b), "15:30", end)),
	);

test("late_day: delivery on 4 of 5 days with a class ending 18:00 or later", () => {
	const found = detectPatterns(lateWindow("19:00"), NOW).patterns;
	assert.deepEqual(
		found.map((p) => p.key),
		["late_day:delivery"],
	);
	assert.equal(found[0]?.matched, 4);
	assert.equal(found[0]?.of, 5);
	assert.equal(found[0]?.situation.label, "days booked past 6 pm");
});

test("late_day: a class ending exactly 18:00 is late, 17:30 is not", () => {
	assert.deepEqual(keys(lateWindow("18:00")), ["late_day:delivery"]);
	assert.deepEqual(keys(lateWindow("17:30")), []);
});

test("late_day: not found when delivery is bought on other days just as often", () => {
	const elsewhere = [2, 3, 4, 7, 8, 9, 12, 13, 14, 17, 18, 19].map((b) =>
		buy(ago(b), "delivery", "20:00"),
	);
	const w = lateWindow("19:00");
	w.transactions.push(...elsewhere);
	assert.deepEqual(keys(w), []);
});

// --- before_deadline ---

test("before_deadline: bought on the eve of deadlines, not on the day", () => {
	// Deadlines on ago(2), ago(7), ...; their eves are ago(3), ago(8), ...
	const deadlines = [2, 7, 12, 17, 22];
	const eves = deadlines.map((b) => b + 1);
	const w = window(
		eves.slice(0, 4).map((b) => buy(ago(b), "delivery", "20:00")),
		deadlines.map((b) => due(ago(b))),
	);
	const found = detectPatterns(w, NOW).patterns;
	assert.deepEqual(
		found.map((p) => p.key),
		["before_deadline:delivery"],
	);
	assert.equal(found[0]?.matched, 4);
	assert.equal(found[0]?.of, 5);
	assert.equal(found[0]?.situation.label, "days before a deadline");
});

// --- after_workout ---

const gymWindow = (
	purchaseTime: string,
	workout: (date: string) => RawWindow["workouts"][number],
) =>
	window(
		CASES.map((b) => buy(ago(b), "delivery", purchaseTime)),
		[],
		CASES.map((b) => workout(ago(b))),
	);
const trained = (from: string, to: string) => (date: string) => ({
	startedAt: at(date, from),
	endedAt: at(date, to),
});

test("after_workout: a purchase within 120 minutes after the end counts", () => {
	for (const time of ["18:00", "19:00", "20:00"]) {
		const found = detectPatterns(
			gymWindow(time, trained("17:00", "18:00")),
			NOW,
		).patterns;
		// A care pattern about training days may follow it; the situational
		// one is the first.
		assert.equal(found[0]?.key, "after_workout:delivery", time);
		assert.equal(found[0]?.matched, 5);
		assert.equal(found[0]?.of, 5);
		assert.equal(found[0]?.situation.label, "workouts");
	}
});

test("after_workout: 121 minutes after, or before the end, is only a gym day", () => {
	for (const time of ["20:01", "17:30", "16:00"]) {
		const k = keys(gymWindow(time, trained("17:00", "18:00")));
		assert.ok(!k.includes("after_workout:delivery"), time);
		assert.deepEqual(k, ["gym_day:delivery"], time);
	}
});

test("after_workout: a Trained today tap (end == start) never makes one", () => {
	const tap = (date: string) => ({
		startedAt: at(date, "17:00"),
		endedAt: at(date, "17:00"),
	});
	const none = (date: string) => ({ startedAt: at(date, "17:00") });
	for (const workout of [tap, none]) {
		const k = keys(gymWindow("18:00", workout));
		assert.ok(!k.some((x) => x.startsWith("after_workout")));
		assert.deepEqual(k, ["gym_day:delivery"]);
	}
});

// --- unit: lateDays, workoutEnds ---

test("lateDays: only timed events ending at or after 18:00", () => {
	const events: RawEvent[] = [
		lesson("2026-12-01", "10:00", "17:59"),
		lesson("2026-12-02", "16:00", "18:00"),
		{ ...lesson("2026-12-03", "10:00", "20:00"), kind: "all_day" },
		{ ...lesson("2026-12-04", "10:00", "20:00"), kind: "deadline" },
	];
	assert.deepEqual([...lateDays(events)], ["2026-12-02"]);
});

test("lateDays: an event past midnight is late on the day it started", () => {
	const past: RawEvent = {
		kind: "class",
		title: "Night lab",
		startsAt: at("2026-12-01", "22:00"),
		endsAt: at("2026-12-02", "01:00"),
	};
	assert.deepEqual([...lateDays([past])], ["2026-12-01"]);
});

test("workoutEnds: local end minutes per day; taps and open ones are skipped", () => {
	const ends = workoutEnds([
		{
			startedAt: at("2026-12-01", "17:00"),
			endedAt: at("2026-12-01", "18:15"),
		},
		{
			startedAt: at("2026-12-01", "07:00"),
			endedAt: at("2026-12-01", "08:00"),
		},
		{
			startedAt: at("2026-12-02", "17:00"),
			endedAt: at("2026-12-02", "17:00"),
		},
		{ startedAt: at("2026-12-03", "17:00"), endedAt: null },
		{ startedAt: at("2026-12-04", "17:00") },
	]);
	assert.deepEqual([...ends], [["2026-12-01", [1095, 480]]]);
});

test("workoutEnds: a workout past midnight ends at 1440 on its start day", () => {
	const ends = workoutEnds([
		{
			startedAt: at("2026-12-01", "23:30"),
			endedAt: at("2026-12-02", "00:30"),
		},
	]);
	assert.deepEqual([...ends], [["2026-12-01", [1440]]]);
});
