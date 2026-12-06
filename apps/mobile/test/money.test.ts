import assert from "node:assert/strict";
import { test } from "node:test";
import type { MemoryAid } from "@moosa/shared";
import { aidLines, choicesFor, savingGoalPick } from "../lib/money-data";

test("the guessed category comes first and appears once", () => {
	const list = choicesFor("out", { category: "bars", why: "x" });
	assert.equal(list[0].category, "bars");
	assert.equal(list.filter((c) => c.category === "bars").length, 1);
});

test("moving the guess first keeps the rest in order", () => {
	const base = choicesFor("out").map((c) => c.category);
	const list = choicesFor("out", { category: "transport", why: "x" });
	assert.deepEqual(
		list.map((c) => c.category),
		["transport", ...base.filter((c) => c !== "transport")],
	);
});

const aid: MemoryAid = {
	id: "00000000-0000-4000-8000-000000000001",
	occurredAt: "2026-11-28T22:40:00.000Z",
	dateOnly: false,
	amount: { amount: "2800", currency: "HUF" },
	place: "Budapest VII",
	events: [],
	nearby: [],
};

test("a date-only aid shows no time, a timed one does", () => {
	const dateOnly = aidLines({ ...aid, dateOnly: true });
	assert.equal(
		dateOnly.when.replaceAll("\u00a0", " "),
		"Sat 28 Nov · 2 800 Ft · Budapest VII",
	);
	assert.doesNotMatch(dateOnly.when, /\d\d:\d\d/);
	assert.match(aidLines(aid).when, /^Sat 28 Nov, 23:40 · /);
});

test("calendar and that-day lines appear only with data", () => {
	assert.equal(aidLines(aid).calendar, null);
	assert.equal(aidLines(aid).thatDay, null);
	const full = aidLines({
		...aid,
		place: null,
		events: [
			{
				title: "Dinner",
				startsAt: "2026-11-28T18:00:00.000Z",
				endsAt: "2026-11-28T20:00:00.000Z",
			},
		],
		nearby: [
			{
				merchant: "Wolt",
				occurredAt: aid.occurredAt,
				dateOnly: true,
				amount: { amount: "4200", currency: "HUF" },
			},
			{
				merchant: "Bolt",
				occurredAt: aid.occurredAt,
				dateOnly: true,
				amount: { amount: "1900", currency: "HUF" },
			},
		],
	});
	assert.equal(
		full.when.replaceAll("\u00a0", " "),
		"Sat 28 Nov, 23:40 · 2 800 Ft",
	);
	assert.equal(full.calendar, 'In your calendar: "Dinner" (19:00–)');
	assert.equal(
		full.thatDay?.replaceAll("\u00a0", " "),
		"That day: Wolt 4 200 Ft, Bolt 1 900 Ft",
	);
});

test("a saving goes to the goal that shares a whole word with it", () => {
	const goals = [
		{ id: "a", label: "Ski trip in February" },
		{ id: "b", label: "New laptop" },
	];
	assert.equal(savingGoalPick("Ski", goals), "a");
	assert.equal(savingGoalPick("Savings vault", goals), null);
});
