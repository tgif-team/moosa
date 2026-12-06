import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Pattern, PatternSituation } from "@moosa/shared";
import {
	appliesToday,
	type DayData,
	patternsDue,
} from "../../src/lib/notify/pattern-due";
import { shiftDay } from "../../src/lib/patterns/similar";
import type { RawEvent, RawTransaction } from "../../src/lib/review/load";

// Tuesday; Budapest is UTC+1 in December.
const TODAY = "2026-12-08";
const at = (time: string, day = TODAY) => new Date(`${day}T${time}:00+01:00`);

type P = Pick<
	Pattern,
	"situation" | "category" | "typicalTime" | "care" | "verdict"
>;

const pattern = (
	kind: PatternSituation["kind"],
	over: Partial<P> & Partial<PatternSituation> = {},
): P => ({
	situation: {
		kind,
		weekday: over.weekday ?? null,
		timeOfDay: over.timeOfDay ?? null,
		label: "days",
	},
	category: over.category ?? "fast_food",
	typicalTime: over.typicalTime === undefined ? "12:30" : over.typicalTime,
	care: over.care,
	verdict: over.verdict ?? "none",
});

const data = (over: Partial<DayData> = {}): DayData => ({
	transactions: [],
	events: [],
	workouts: [],
	...over,
});

const event = (
	kind: RawEvent["kind"],
	from: string,
	to: string,
	day = TODAY,
): RawEvent => ({
	id: `${day}-${from}-${kind}`,
	kind,
	title: "x",
	startsAt: at(from, day),
	endsAt: at(to, day),
});

const bought = (
	category: string,
	time: string,
	over: Partial<RawTransaction> = {},
): RawTransaction => ({
	id: `${category}-${time}`,
	amount: "2000",
	currency: "HUF",
	merchantRaw: "Shop",
	merchantName: "Shop",
	category,
	occurredAt: at(time),
	source: "manual",
	locationType: null,
	...over,
});

const longClass = event("class", "09:00", "15:00");

const due = (p: P, now: Date, d: DayData = data(), fine?: Set<string>) =>
	patternsDue({ patterns: [p], data: d, now, fine }).length === 1;

/** Each situation: the data that makes today a case, and data that does not. */
const CASES: [string, P, DayData, DayData | null][] = [
	[
		"weekday",
		pattern("weekday", { weekday: "tue" }),
		data(),
		data({ events: [longClass] }),
	],
	[
		"long_weekday",
		pattern("long_weekday", { weekday: "tue" }),
		data({ events: [longClass] }),
		data({ events: [event("class", "09:00", "13:00")] }),
	],
	["long_day", pattern("long_day"), data({ events: [longClass] }), data()],
	[
		"deadline",
		pattern("deadline"),
		data({ events: [event("deadline", "23:00", "23:00")] }),
		// The eve does not count outside the care patterns, as in detect.ts.
		data({
			events: [event("deadline", "23:00", "23:00", shiftDay(TODAY, 1))],
		}),
	],
	[
		"gym_day",
		pattern("gym_day"),
		data({ workouts: [{ startedAt: at("08:00") }] }),
		data({ workouts: [{ startedAt: at("08:00", shiftDay(TODAY, -1)) }] }),
	],
	[
		"time_of_day",
		pattern("time_of_day", { timeOfDay: "afternoon" }),
		data(),
		null,
	],
];

describe("pattern heads-up: due rules", () => {
	for (const [name, p, yes, no] of CASES) {
		test(`${name} with a usual time: 30 minutes before until it`, () => {
			assert.equal(due(p, at("11:59"), yes), false);
			assert.equal(due(p, at("12:00"), yes), true);
			assert.equal(due(p, at("12:30"), yes), true);
			assert.equal(due(p, at("12:31"), yes), false);
			if (no) assert.equal(due(p, at("12:15"), no), false);
		});

		test(`${name} without a usual time`, () => {
			const untimed = { ...p, typicalTime: null };
			const [before, start, end, after] =
				name === "time_of_day"
					? ["11:59", "12:00", "12:30", "12:31"]
					: ["09:59", "10:00", "10:30", "10:31"];
			assert.equal(due(untimed, at(before), yes), false);
			assert.equal(due(untimed, at(start), yes), true);
			assert.equal(due(untimed, at(end), yes), true);
			assert.equal(due(untimed, at(after), yes), false);
		});
	}

	test("another weekday is not a case", () => {
		const p = pattern("weekday", { weekday: "wed" });
		assert.equal(due(p, at("12:15")), false);
	});

	test("a morning band waits for 08:00; the night band is never sent", () => {
		const morning = pattern("time_of_day", {
			timeOfDay: "morning",
			typicalTime: null,
		});
		assert.equal(due(morning, at("07:59")), false);
		assert.equal(due(morning, at("08:00")), true);
		const night = pattern("time_of_day", {
			timeOfDay: "night",
			typicalTime: null,
		});
		assert.equal(due(night, at("22:00")), false);
	});

	test("never between 22:00 and 08:00", () => {
		const late = pattern("time_of_day", { typicalTime: "22:15" });
		assert.equal(due(late, at("21:59")), true);
		assert.equal(due(late, at("22:00")), false);
		const early = pattern("time_of_day", { typicalTime: "08:10" });
		assert.equal(due(early, at("07:59")), false);
		assert.equal(due(early, at("08:00")), true);
	});

	test("long_since_food: when the six-hour gap opens", () => {
		const p = pattern("long_since_food", { typicalTime: "20:00" });
		const d = data({
			transactions: [bought("canteen", "08:30"), bought("groceries", "12:00")],
		});
		assert.equal(due(p, at("17:59"), d), false);
		assert.equal(due(p, at("18:00"), d), true);
		assert.equal(due(p, at("18:30"), d), true);
		assert.equal(due(p, at("18:31"), d), false);
		assert.equal(due({ ...p, typicalTime: null }, at("18:15"), d), true);
		// No food today, or only a date: nothing to count from.
		assert.equal(due(p, at("18:15")), false);
		const dateOnly = data({
			transactions: [bought("canteen", "12:00", { dateOnly: true })],
		});
		assert.equal(due(p, at("18:15"), dateOnly), false);
	});

	test("not when the category was already bought today", () => {
		const p = pattern("time_of_day");
		const d = data({ transactions: [bought("fast_food", "09:00")] });
		assert.equal(due(p, at("12:15"), d), false);
		const refund = data({
			transactions: [bought("fast_food", "09:00", { amount: "-2000" })],
		});
		assert.equal(due(p, at("12:15"), refund), true);
	});

	test("every verdict but fine; a fine category stays quiet", () => {
		for (const verdict of ["none", "yes", "tweak"] as const)
			assert.equal(due(pattern("time_of_day", { verdict }), at("12:15")), true);
		assert.equal(
			due(pattern("time_of_day", { verdict: "fine" }), at("12:15")),
			false,
		);
		assert.equal(
			due(pattern("time_of_day"), at("12:15"), data(), new Set(["fast_food"])),
			false,
		);
	});
});

describe("pattern heads-up: care patterns", () => {
	// Four weeks of two-hour days, so today is compared with the user's usual.
	const usual = Array.from({ length: 28 }, (_, i) =>
		event("class", "09:00", "11:00", shiftDay(TODAY, -(i + 1))),
	);
	const hardDay = (kind: PatternSituation["kind"]) =>
		pattern(kind, {
			weekday: kind === "long_weekday" ? "tue" : null,
			care: {
				kind: "hard_day",
				question: "?",
				option: { line: "You could.", source: "idea", sourceNote: "n" },
			},
		});
	const heavy = event("class", "09:00", "20:00");

	test("long means long for this user, not five hours", () => {
		const ordinary = event("class", "09:00", "11:00");
		for (const kind of ["long_day", "long_weekday"] as const) {
			const p = hardDay(kind);
			assert.ok(
				appliesToday(p, data({ events: [...usual, heavy] }), at("12:00")),
			);
			assert.ok(
				!appliesToday(p, data({ events: [...usual, ordinary] }), at("12:00")),
			);
		}
	});

	test("a deadline's eve counts", () => {
		const tomorrow = event("deadline", "23:00", "23:00", shiftDay(TODAY, 1));
		const events = [...usual, event("class", "09:00", "17:00"), tomorrow];
		assert.ok(appliesToday(hardDay("deadline"), data({ events }), at("12:00")));
		assert.ok(
			!appliesToday(hardDay("deadline"), data({ events: usual }), at("12:00")),
		);
	});

	test("a training day needs a workout today", () => {
		const p = pattern("gym_day", {
			care: {
				kind: "training_day",
				question: "?",
				option: { line: "You could.", source: "idea", sourceNote: "n" },
			},
		});
		assert.ok(!appliesToday(p, data(), at("12:00")));
		assert.ok(
			appliesToday(
				p,
				data({ workouts: [{ startedAt: at("10:00") }] }),
				at("12:00"),
			),
		);
	});
});
