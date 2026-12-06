import assert from "node:assert/strict";
import { test } from "node:test";
import { daySchema } from "@moosa/shared";
import {
	buildDay,
	type DaysInput,
	mainCurrency,
} from "../../src/lib/days/build";
import type { RawTransaction } from "../../src/lib/review/load";

// Tuesday 1 December 2026 (UTC+1).
const DAY = "2026-12-01";
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
const buy = (
	time: string,
	amount = "1000",
	extra: Partial<RawTransaction> & { dateOnly?: boolean } = {},
): RawTransaction & { dateOnly?: boolean } => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount,
	currency: "HUF",
	merchantRaw: "SHOP",
	merchantName: null,
	category: "delivery",
	occurredAt: at(DAY, time),
	source: "bank",
	locationType: null,
	...extra,
});

const input = (over: Partial<DaysInput> = {}): DaysInput => ({
	events: [],
	workouts: [],
	transactions: [],
	patternDays: new Map(),
	comparisonDays: new Map(),
	...over,
});

const klass = (title: string, from: string, to: string, date = DAY) => ({
	kind: "class" as const,
	title,
	startsAt: at(date, from),
	endsAt: at(date, to),
});

test("an empty day is a valid empty day", () => {
	const day = buildDay(DAY, input(), "HUF");
	assert.deepEqual(daySchema.parse(day), day);
	assert.deepEqual(day.events, []);
	assert.deepEqual(day.purchases, []);
	assert.deepEqual(day.spent, { amount: "0", currency: "HUF" });
	assert.equal(day.bookedHours, 0);
	assert.equal(day.lastEnd, null);
});

test("events are sorted: all-day first, then by start", () => {
	const day = buildDay(
		DAY,
		input({
			events: [
				klass("Late", "16:00", "18:00"),
				klass("Early", "08:00", "09:30"),
				{
					kind: "all_day",
					title: "Open day",
					startsAt: at(DAY, "00:00"),
					endsAt: at("2026-12-02", "00:00"),
				},
				{
					kind: "deadline",
					title: "Essay",
					startsAt: at(DAY, "12:00"),
					endsAt: at(DAY, "12:00"),
				},
			],
		}),
		"HUF",
	);
	assert.deepEqual(
		day.events.map((e) => [e.title, e.kind, e.startMin, e.endMin]),
		[
			["Open day", "all_day", 0, 1440],
			["Early", "class", 480, 570],
			["Essay", "deadline", 720, 720],
			["Late", "class", 960, 1080],
		],
	);
	assert.equal(day.lastEnd, "18:00");
	assert.equal(day.bookedHours, 3.5);
});

test("an exam with a class row and a deadline row shows once, due", () => {
	const day = buildDay(
		DAY,
		input({
			events: [
				klass("Statistics exam", "10:00", "12:00"),
				{
					kind: "deadline",
					title: "Statistics exam",
					startsAt: at(DAY, "10:00"),
					endsAt: at(DAY, "10:00"),
				},
				// A deadline at another time stays its own row.
				{
					kind: "deadline",
					title: "Statistics exam",
					startsAt: at(DAY, "23:59"),
					endsAt: at(DAY, "23:59"),
				},
			],
		}),
		"HUF",
	);
	assert.deepEqual(
		day.events.map((e) => [e.title, e.kind, e.due, e.startMin]),
		[
			["Statistics exam", "class", true, 600],
			["Statistics exam", "deadline", true, 1439],
		],
	);
	// A plain class is not due.
	const plain = buildDay(
		DAY,
		input({ events: [klass("Maths", "10:00", "12:00")] }),
		"HUF",
	);
	assert.equal(plain.events[0]?.due, false);
});

test("an all-day event spanning days is on each of them, not after its end", () => {
	const trip = {
		kind: "all_day" as const,
		title: "Trip",
		startsAt: at("2026-11-30", "00:00"),
		// Exclusive end: the 3rd morning.
		endsAt: at("2026-12-03", "00:00"),
	};
	const on = (date: string) =>
		buildDay(date, input({ events: [trip] }), "HUF").events.map((e) => e.title);
	assert.deepEqual(on("2026-11-29"), []);
	assert.deepEqual(on("2026-11-30"), ["Trip"]);
	assert.deepEqual(on("2026-12-01"), ["Trip"]);
	assert.deepEqual(on("2026-12-02"), ["Trip"]);
	assert.deepEqual(on("2026-12-03"), []);
});

test("an event past midnight ends after 1440 and sets the last end", () => {
	const day = buildDay(
		DAY,
		input({
			events: [
				{
					kind: "class",
					title: "Night lab",
					startsAt: at(DAY, "22:00"),
					endsAt: at("2026-12-02", "01:00"),
				},
			],
		}),
		"HUF",
	);
	assert.equal(day.events[0]?.startMin, 1320);
	assert.equal(day.events[0]?.endMin, 1500);
	assert.equal(day.bookedHours, 3);
	assert.equal(day.lastEnd, "01:00");
	// It belongs to the day it started on, not the next.
	assert.deepEqual(
		buildDay(
			"2026-12-02",
			input({
				events: [
					{
						kind: "class",
						title: "Night lab",
						startsAt: at(DAY, "22:00"),
						endsAt: at("2026-12-02", "01:00"),
					},
				],
			}),
			"HUF",
		).events,
		[],
	);
});

test("purchases: oldest first, date-only ones last without minutes", () => {
	const day = buildDay(
		DAY,
		input({
			transactions: [
				buy("12:00", "1000", { dateOnly: true }),
				buy("20:15", "2000"),
				buy("08:30", "500"),
				// Refunds and other days are not purchases of the day.
				buy("09:00", "-700"),
				{ ...buy("09:00", "300"), occurredAt: at("2026-11-30", "09:00") },
			],
		}),
		"HUF",
	);
	assert.deepEqual(
		day.purchases.map((p) => [p.transaction.money.amount, p.minutes]),
		[
			["500", 510],
			["2000", 1215],
			["1000", null],
		],
	);
	assert.deepEqual(day.spent, { amount: "3500", currency: "HUF" });
});

test("spent adds only the main currency, and mainCurrency is the most used", () => {
	const rows = [
		buy("10:00", "1000"),
		buy("11:00", "2000"),
		buy("12:00", "50", { currency: "EUR" }),
	];
	assert.equal(mainCurrency(rows), "HUF");
	assert.equal(mainCurrency([]), "HUF");
	assert.equal(mainCurrency([{ currency: "EUR" }, { currency: "HUF" }]), "EUR");
	const day = buildDay(DAY, input({ transactions: rows }), "HUF");
	assert.equal(day.purchases.length, 3);
	assert.deepEqual(day.spent, { amount: "3000", currency: "HUF" });
	assert.deepEqual(buildDay(DAY, input({ transactions: rows }), "EUR").spent, {
		amount: "50",
		currency: "EUR",
	});
});

test("pattern and comparison ids come from the maps, for this day only", () => {
	const day = buildDay(
		DAY,
		input({
			patternDays: new Map([
				["p1", [DAY, "2026-11-24"]],
				["p2", ["2026-11-24"]],
				["p3", [DAY]],
			]),
			comparisonDays: new Map([
				["busy_free:food", [DAY]],
				["busy_free:all", ["2026-11-24"]],
			]),
		}),
		"HUF",
	);
	assert.deepEqual(day.patternIds, ["p1", "p3"]);
	assert.deepEqual(day.comparisonIds, ["busy_free:food"]);
});

test("workouts: a timed one has minutes, a tap has none and sorts after", () => {
	const day = buildDay(
		DAY,
		input({
			workouts: [
				{ startedAt: at(DAY, "09:00"), endedAt: at(DAY, "09:00") },
				{ startedAt: at(DAY, "17:00"), endedAt: at(DAY, "18:15") },
				{ startedAt: at(DAY, "07:00"), endedAt: null },
				{
					startedAt: at("2026-11-30", "07:00"),
					endedAt: at("2026-11-30", "08:00"),
				},
			],
		}),
		"HUF",
	);
	assert.deepEqual(day.workouts, [
		{ startMin: 1020, endMin: 1095 },
		{ startMin: null, endMin: null },
		{ startMin: null, endMin: null },
	]);
});
