import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type DayLoadEvent,
	dayLoad,
	hoursWords,
} from "../../src/lib/score/day-load";
import { addDays, at } from "./helpers";

// 2026-11-03 is a Tuesday (CET, after the clock change).
const TARGET = "2026-11-03";

const timed = (date: string, from: string, to: string): DayLoadEvent => ({
	kind: "class",
	startsAt: at(date, from),
	endsAt: at(date, to),
});

const isWeekend = (d: string) => {
	const w = new Date(`${d}T00:00:00Z`).getUTCDay();
	return w === 0 || w === 6;
};

/** One timed event every weekday in the 28 days before `date`. */
function workdays(date: string, from: string, to: string): DayLoadEvent[] {
	const out: DayLoadEvent[] = [];
	for (let i = 28; i >= 1; i--) {
		const d = addDays(date, -i);
		if (!isWeekend(d)) out.push(timed(d, from, to));
	}
	return out;
}

const longDay = timed(TARGET, "08:00", "19:30");

test("someone who always works long hours: a long day is not heavy", () => {
	const r = dayLoad({
		date: TARGET,
		events: [...workdays(TARGET, "08:00", "19:00"), longDay],
	});
	assert.ok(r?.baseline && r.heaviness !== null);
	assert.equal(r.baseline.basis, "weekday");
	assert.equal(r.baseline.samples, 4);
	assert.equal(r.confidence, 1);
	assert.equal(r.day.bookedHours, 11.5);
	assert.ok(r.heaviness < 0.2, `heaviness ${r.heaviness}`);
	assert.equal(
		r.facts[0],
		"Booked until 19:30, half an hour later than you usually finish",
	);
	assert.equal(r.facts[1], "11½ hours booked, about your usual");
});

test("a usually light person: the same day is heavy", () => {
	const r = dayLoad({
		date: TARGET,
		events: [...workdays(TARGET, "10:00", "13:00"), longDay],
	});
	assert.ok(r?.compared && r.heaviness !== null);
	assert.ok(r.heaviness > 0.9, `heaviness ${r.heaviness}`);
	assert.equal(r.compared.bookedHoursDelta, 8.5);
	assert.equal(r.compared.bookedHoursPercentile, 1);
	assert.deepEqual(r.facts, [
		"Booked until 19:30, 6½ hours later than you usually finish",
		"11½ hours booked, more than on 4 of your last 4 Tuesdays (usually 3 hours)",
		"Started at 08:00, 2 hours earlier than usual",
	]);
});

test("classes until 19:00 against a usual 16:30 finish", () => {
	const r = dayLoad({
		date: TARGET,
		events: [
			...workdays(TARGET, "12:30", "16:30"),
			timed(TARGET, "15:00", "19:00"),
		],
	});
	assert.ok(r?.compared && r.heaviness !== null);
	assert.equal(r.day.lastEnd, "19:00");
	assert.equal(r.compared.lastEndDeltaMin, 150);
	assert.equal(r.compared.bookedHoursDelta, 0);
	assert.equal(
		r.facts[0],
		"Booked until 19:00, 2½ hours later than you usually finish",
	);
	// Only the late end counts: 1 − e^(−0.35 · (2.5 − 0.5)) ≈ 0.50.
	assert.equal(r.heaviness, 0.5);
});

test("no calendar data: null", () => {
	assert.equal(dayLoad({ date: TARGET, events: [] }), null);
	// A day before the calendar starts says nothing either.
	assert.equal(dayLoad({ date: addDays(TARGET, -5), events: [longDay] }), null);
});

test("too little history: facts only, no heaviness, no confidence", () => {
	const r = dayLoad({
		date: TARGET,
		events: [
			timed(addDays(TARGET, -1), "10:00", "13:00"),
			timed(addDays(TARGET, -2), "10:00", "13:00"),
			longDay,
		],
	});
	assert.ok(r);
	assert.equal(r.baseline, null);
	assert.equal(r.compared, null);
	assert.equal(r.heaviness, null);
	assert.equal(r.confidence, 0);
	assert.deepEqual(r.facts, [
		"Booked until 19:30",
		"11½ hours booked",
		"Too few days in your calendar to compare yet",
	]);
});

test("a short history falls back to every busy day, with lower confidence", () => {
	const events = [1, 2, 3, 4, 5].map((i) =>
		timed(addDays(TARGET, -i), "09:00", "15:00"),
	);
	const r = dayLoad({ date: TARGET, events: [...events, longDay] });
	assert.ok(r?.baseline);
	assert.equal(r.baseline.basis, "all_days");
	assert.equal(r.baseline.samples, 5);
	assert.equal(r.confidence, 0.5);
});

test("all-day events book no hours", () => {
	const r = dayLoad({
		date: TARGET,
		events: [
			...workdays(TARGET, "10:00", "13:00"),
			timed(TARGET, "10:00", "13:00"),
			{
				kind: "all_day",
				startsAt: `${TARGET}T00:00:00+01:00`,
				endsAt: `${addDays(TARGET, 1)}T00:00:00+01:00`,
			},
		],
	});
	assert.ok(r);
	assert.equal(r.day.allDayEvents, 1);
	assert.equal(r.day.bookedHours, 3);
	assert.equal(r.day.events, 1);
	assert.equal(r.heaviness, 0);
});

test("an event past midnight belongs to the day it starts", () => {
	const r = dayLoad({
		date: TARGET,
		events: [
			...workdays(TARGET, "10:00", "13:00"),
			timed(TARGET, "10:00", "13:00"),
			{
				kind: "class",
				startsAt: at(TARGET, "22:00"),
				endsAt: at(addDays(TARGET, 1), "01:30"),
			},
		],
	});
	assert.ok(r?.compared);
	assert.equal(r.day.bookedHours, 6.5);
	assert.equal(r.day.lastEndMin, 25 * 60 + 30);
	assert.equal(r.day.lastEnd, "01:30");
	assert.equal(
		r.facts[0],
		"Booked until 01:30 (past midnight), 12½ hours later than you usually finish",
	);
	// The next day does not inherit it.
	const next = dayLoad({
		date: addDays(TARGET, 1),
		events: [
			timed(TARGET, "22:00", "23:00"),
			{
				kind: "class",
				startsAt: at(TARGET, "22:00"),
				endsAt: at(addDays(TARGET, 1), "01:30"),
			},
		],
	});
	assert.equal(next?.day.events, 0);
});

test("an unusual deadline adds load; a workout adds none", () => {
	const base = [
		...workdays(TARGET, "10:00", "13:00"),
		timed(TARGET, "10:00", "13:00"),
	];
	const plain = dayLoad({ date: TARGET, events: base });
	const deadline = dayLoad({
		date: TARGET,
		events: [
			...base,
			{
				kind: "deadline",
				startsAt: at(addDays(TARGET, 1), "23:59"),
				endsAt: at(addDays(TARGET, 1), "23:59"),
			},
		],
	});
	const gym = dayLoad({
		date: TARGET,
		events: base,
		workouts: [{ startedAt: at(TARGET, "17:30") }],
	});
	assert.equal(plain?.heaviness, 0);
	assert.ok(deadline?.day.deadlineSoon);
	// 1 − e^(−0.5) ≈ 0.39
	assert.equal(deadline?.heaviness, 0.39);
	assert.ok(deadline?.facts.includes("A deadline due today or tomorrow"));
	assert.ok(gym?.day.workout);
	assert.equal(gym?.heaviness, 0);
	assert.ok(gym?.facts.includes("A workout"));
});

test("no event titles reach the facts", () => {
	const events = workdays(TARGET, "10:00", "13:00").map((e) => ({
		...e,
		title: "Secret meeting with Anna",
	}));
	const r = dayLoad({ date: TARGET, events: [...events, longDay] });
	assert.ok(r);
	for (const f of r.facts) assert.ok(!/secret|anna/i.test(f), f);
});

test("hours in words", () => {
	assert.equal(hoursWords(0.5), "half an hour");
	assert.equal(hoursWords(1), "an hour");
	assert.equal(hoursWords(2.5), "2½ hours");
	assert.equal(hoursWords(-1.4), "1½ hours");
});
