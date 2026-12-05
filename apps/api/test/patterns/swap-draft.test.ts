// A drafted Swap goal, put through the score engine's own matching: it must
// count the purchases its words say it counts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Goal, goalSchema, type PatternSituation } from "@moosa/shared";
import { swapDraft } from "../../src/lib/patterns/service";
import {
	buildWindow,
	type RawEvent,
	type RawTransaction,
	scoreInputFor,
} from "../../src/lib/review/load";
import { dayOf, prepare } from "../../src/lib/score/days";
import { swapHits } from "../../src/lib/score/goals";
import { parseSituation } from "../../src/lib/score/match";

// 1 December 2026 is a Tuesday, 5 December a Saturday.
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

type Buy = [date: string, time: string, dateOnly?: boolean];

type Setup = {
	events?: RawEvent[];
	workouts?: string[];
	category?: string;
};

/** Which of the purchases the draft for this pattern counts as "avoid". */
function counted(
	situation: Partial<PatternSituation> & { kind: PatternSituation["kind"] },
	label: string,
	buys: Buy[],
	{ events = [], workouts = [], category = "fast_food" }: Setup = {},
): string[] {
	const goal = goalSchema.parse({
		...swapDraft({
			situation: { weekday: null, timeOfDay: null, label, ...situation },
			category,
		}),
		id: "00000000-0000-4000-9000-000000000001",
	}) as Extract<Goal, { type: "swap" }>;
	const transactions: RawTransaction[] = buys.map(
		([date, time, dateOnly], i) => ({
			id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
			amount: "3000",
			currency: "HUF",
			// Nothing in the name: only the category can match.
			merchantRaw: "SHOP",
			merchantName: null,
			category,
			occurredAt: at(date, time),
			source: "seed",
			locationType: null,
			dateOnly,
		}),
	);
	const window = buildWindow(
		{
			transactions,
			events,
			workouts: workouts.map((d) => ({ startedAt: at(d, "17:30") })),
			goals: [goal],
			reflections: [],
		},
		"2026-12-01",
		"2026-12-07",
	);
	const prepared = prepare(scoreInputFor(window, "2026-12-07"));
	return buys
		.filter(([date], i) =>
			swapHits(dayOf(prepared, date), goal).avoid.some(
				(x) => x.t.id === transactions[i]?.id,
			),
		)
		.map(([date, time]) => `${date} ${time}`);
}

const week: Buy[] = [
	["2026-12-01", "17:20"],
	["2026-12-02", "17:20"],
	["2026-12-05", "17:20"],
];

const event = (
	kind: "class" | "deadline",
	date: string,
	from: string,
	to = from,
): RawEvent => ({
	kind,
	title: "x",
	startsAt: at(date, from),
	endsAt: at(date, to),
});

test("long weekday and weekday count that weekday only", () => {
	assert.deepEqual(
		counted({ kind: "long_weekday", weekday: "tue" }, "long Tuesdays", week),
		["2026-12-01 17:20"],
	);
	assert.deepEqual(
		counted({ kind: "weekday", weekday: "wed" }, "Wednesdays", week),
		["2026-12-02 17:20"],
	);
	// The plural names one day; the weekend is not meant.
	assert.deepEqual(
		counted({ kind: "weekday", weekday: "sat" }, "Saturdays", [
			["2026-12-05", "22:00"],
			["2026-12-06", "22:00"],
		]),
		["2026-12-05 22:00"],
	);
});

test("long days, deadline days and gym days", () => {
	assert.deepEqual(
		counted({ kind: "long_day" }, "long days", week, {
			events: [event("class", "2026-12-02", "08:00", "17:00")],
		}),
		["2026-12-02 17:20"],
	);
	assert.deepEqual(
		counted({ kind: "deadline" }, "deadline days", week, {
			events: [event("deadline", "2026-12-02", "23:59")],
		}),
		// Within 48 hours before it, as the words say.
		["2026-12-01 17:20", "2026-12-02 17:20"],
	);
	assert.deepEqual(
		counted({ kind: "gym_day" }, "gym days", week, {
			workouts: ["2026-12-05"],
		}),
		["2026-12-05 17:20"],
	);
});

test("times of day follow the bands of lib/context.ts", () => {
	const buys: Buy[] = [
		["2026-12-01", "04:59"],
		["2026-12-01", "05:00"],
		["2026-12-01", "11:59"],
		["2026-12-01", "12:00"],
		["2026-12-01", "16:59"],
		["2026-12-01", "17:00"],
		["2026-12-01", "21:59"],
		["2026-12-01", "22:00"],
		// A date-only row has no time of day to count.
		["2026-12-02", "12:00", true],
	];
	const times = (
		timeOfDay: "morning" | "afternoon" | "evening" | "night",
		label: string,
	) =>
		counted({ kind: "time_of_day", timeOfDay }, label, buys).map((s) =>
			s.slice(11),
		);
	assert.deepEqual(times("morning", "mornings"), ["05:00", "11:59"]);
	assert.deepEqual(times("afternoon", "afternoons"), ["12:00", "16:59"]);
	assert.deepEqual(times("evening", "evenings"), ["17:00", "21:59"]);
	assert.deepEqual(times("night", "nights"), ["04:59", "22:00"]);
});

test("a food gap cannot be expressed: the goal and its words say every day", () => {
	const situation = {
		kind: "long_since_food",
		weekday: null,
		timeOfDay: null,
		label: "days with 6 hours between food purchases",
	} as const;
	assert.deepEqual(swapDraft({ situation, category: "delivery" }), {
		type: "swap",
		originalWords: "On any day, I'd like to choose groceries over delivery.",
		situation: "any day",
		avoid: "delivery",
		prefer: "groceries",
	});
	assert.equal(
		counted(situation, situation.label, week, { category: "delivery" }).length,
		3,
	);
});

test("a category outside the presets is matched by its own name", () => {
	for (const category of ["canteen", "online_games"])
		assert.deepEqual(
			counted({ kind: "weekday", weekday: "tue" }, "Tuesdays", week, {
				category,
			}),
			["2026-12-01 17:20"],
			category,
		);
});

test("weekdays and times of day do not change what older strings mean", () => {
	const features = (s: string) => {
		const p = parseSituation(s);
		return [
			...(
				["workout", "longDay", "deadline", "night", "weekend"] as const
			).filter((k) => p[k]),
			...p.weekdays.map((d) => `day ${d}`),
			...p.bands,
		];
	};
	for (const [text, expected] of [
		["on gym days", ["workout"]],
		["gym on Fridays", ["workout"]],
		["weekend evenings", ["night", "weekend"]],
		["late at night", ["night"]],
		["in the evening", ["night"]],
		["saturday", ["weekend"]],
		["after work", []],
		["any day", []],
		["on Mondays", ["day 0"]],
		["monday", ["day 0"]],
		["Saturdays", ["day 5"]],
		["Tuesday mornings", ["day 1", "morning"]],
		["evenings", ["evening"]],
	] as const)
		assert.deepEqual(features(text), expected, text);
});
