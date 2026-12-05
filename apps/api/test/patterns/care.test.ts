import assert from "node:assert/strict";
import { test } from "node:test";
import { patternCareSchema } from "@moosa/shared";
import { PLACES, type Place } from "../../src/lib/moosa/alternatives";
import {
	CARE_MIN_LIFT,
	careSentence,
	deadlineCases,
	defaultHardDays,
	detectCare,
	detectHardDayPatterns,
	detectTrainingDayPattern,
	type HardDayClassifier,
	IDEA_NOTE,
	isRecurringHardDayHabit,
	withCare,
} from "../../src/lib/patterns/care";
import { detectPatterns, MAX_PATTERNS } from "../../src/lib/patterns/detect";
import { swapDraft } from "../../src/lib/patterns/service";
import {
	localDay,
	longDays,
	shiftDay,
	weekdayOf,
} from "../../src/lib/patterns/similar";
import type { DetectedPattern } from "../../src/lib/patterns/types";
import { BANNED_WORDS } from "../../src/lib/review/insight";
import type {
	RawEvent,
	RawTransaction,
	RawWindow,
} from "../../src/lib/review/load";
import { found } from "./fixtures";

// Saturday 5 December 2026.
const NOW = new Date("2026-12-05T10:00:00+01:00");
const TODAY = "2026-12-05";
const ago = (back: number) => shiftDay(TODAY, -back);
const backs = Array.from({ length: 42 }, (_, i) => i + 1);
const on = (wd: number) => backs.map(ago).filter((d) => weekdayOf(d) === wd);
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
const buy = (
	date: string,
	category: string | null,
	time = "19:10",
	extra: Partial<RawTransaction> = {},
): RawTransaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	amount: "3200",
	currency: "HUF",
	merchantRaw: "BURGER KING 12",
	merchantName: "Burger King",
	category,
	occurredAt: at(date, time),
	source: "seed",
	locationType: null,
	...extra,
});

/** A purchase every day, so all 42 days are on record. */
const everyDay = () => backs.map((b) => buy(ago(b), "groceries", "08:00"));

const lesson = (date: string, from: string, to: string): RawEvent => ({
	kind: "class",
	title: "Class",
	startsAt: at(date, from),
	endsAt: at(date, to),
});

const window = (
	transactions: RawTransaction[],
	workouts: string[] = [],
	events: RawEvent[] = [],
): RawWindow => ({
	transactions: [...everyDay(), ...transactions],
	events,
	workouts: workouts.map((d) => ({ startedAt: at(d, "17:30") })),
	goals: [],
	reflections: [],
});

const GUILT =
	/\b(should|fail\w*|bad|overspen\w*|warning|mistake|wrong|blame|guilt\w*|shame\w*|lazy|cheat\w*|again)\b/i;

function assertKind(text: string) {
	const words = new Set(text.toLowerCase().match(/[a-z]+/g) ?? []);
	for (const w of BANNED_WORDS) assert.ok(!words.has(w), `banned "${w}"`);
	assert.doesNotMatch(text, GUILT);
	assert.doesNotMatch(text, /[·●]/);
}

// Training days: Mondays and Wednesdays, 12 in the window.
const mondays = on(1);
const wednesdays = on(3);
const training = [...mondays, ...wednesdays];

test("training days: fast food on most of them is a pattern, credit first", () => {
	const food = training.slice(0, 9).map((d) => buy(d, "fast_food"));
	const p = detectTrainingDayPattern(window(food, training), NOW);
	assert.ok(p);
	assert.equal(p.key, "gym_day:fast_food");
	assert.equal(p.situation.label, "training days");
	assert.equal(p.matched, 9);
	assert.equal(p.of, 12);
	assert.equal(p.care?.kind, "training_day");
	assert.ok(patternCareSchema.safeParse(p.care).success);
	// The evidence lists exactly the training days with fast food, newest first.
	assert.deepEqual(
		p.evidence.map((e) => e.date),
		[...training.slice(0, 9)].sort().reverse(),
	);
	const sentence = careSentence(p) ?? "";
	assert.match(
		sentence,
		/^You trained on 12 days in the last 6 weeks and grabbed fast food on 9 of them\. Going counts\. For next time, you could pack something to eat for after training\.$/,
	);
	assertKind(sentence);
	assert.equal(p.care?.option.source, "idea");
	assert.equal(p.care?.option.sourceNote, IDEA_NOTE);
});

test("no training days, no training pattern", () => {
	const food = training.map((d) => buy(d, "fast_food"));
	assert.equal(detectTrainingDayPattern(window(food, []), NOW), null);
	assert.equal(
		detectCare(window(food, []), NOW).some(
			(p) => p.care?.kind === "training_day",
		),
		false,
	);
});

test("training days: under the minimum is not a pattern", () => {
	// Two days: under MIN_MATCHED (3).
	const two = training.slice(0, 2).map((d) => buy(d, "fast_food"));
	assert.equal(detectTrainingDayPattern(window(two, training), NOW), null);
	// Three of three trained days is enough.
	const three = training.slice(0, 3);
	const p = detectTrainingDayPattern(
		window(
			three.map((d) => buy(d, "fast_food")),
			three,
		),
		NOW,
	);
	assert.equal(p?.matched, 3);
	assert.match(careSentence(p as DetectedPattern) ?? "", /on all 3\./);
	// Half of the trained days is under MIN_SHARE (60%).
	const half = training.slice(0, 6).map((d) => buy(d, "fast_food"));
	assert.equal(detectTrainingDayPattern(window(half, training), NOW), null);
});

test("training days: an everyday habit is not pinned on training", () => {
	// Fast food on 9 of 12 training days, and on most other days too.
	const food = backs
		.map(ago)
		.filter((d, i) => !training.includes(d) && i % 4 !== 0)
		.map((d) => buy(d, "fast_food"));
	const trainedFood = training.slice(0, 9).map((d) => buy(d, "fast_food"));
	assert.equal(
		detectTrainingDayPattern(window([...food, ...trainedFood], training), NOW),
		null,
	);
	assert.ok(CARE_MIN_LIFT > 1);
});

test("training days: delivery words, and a place only when bought on campus", () => {
	const food = training
		.slice(0, 9)
		.map((d) =>
			buy(d, "delivery", "19:10", { locationType: "gym", amount: "4500" }),
		);
	const p = detectTrainingDayPattern(window(food, training), NOW);
	assert.ok(p);
	assert.match(careSentence(p) ?? "", /ordered food delivery on 9 of them/);
	// The gym can be anywhere: the campus list is never offered for it.
	assert.equal(p.care?.option.source, "idea");

	const campus = training
		.slice(0, 9)
		.map((d) =>
			buy(d, "fast_food", "13:10", { locationType: "campus", amount: "3800" }),
		);
	const near = detectTrainingDayPattern(window(campus, training), NOW);
	assert.equal(near?.care?.option.source, "places_list");
	const line = near?.care?.option.line ?? "";
	// A real row of the hand-made list, said to be one.
	assert.ok(PLACES.some((place) => line.startsWith(place.name)));
	assert.match(near?.care?.option.sourceNote ?? "", /hand-made list/);
	assert.match(near?.care?.option.sourceNote ?? "", /Not live data/);
	assertKind(careSentence(near as DetectedPattern) ?? "");
});

test("a place is never invented: an empty list gives the general idea", () => {
	const campus = training
		.slice(0, 9)
		.map((d) =>
			buy(d, "fast_food", "13:10", { locationType: "campus", amount: "3800" }),
		);
	const p = detectTrainingDayPattern(window(campus, training), NOW, {
		places: [] as Place[],
	});
	assert.equal(p?.care?.option.source, "idea");
});

// Long Thursdays: 6 in the window.
const thursdays = on(4);
const longThursdays = thursdays.map((d) => lesson(d, "08:00", "16:00"));

/**
 * The detector's mechanics are tested with a fixed reading of the day
 * (5+ class hours is long, a deadline that day), so the fixtures stay
 * simple. The real default reads the day load against the user's own days:
 * see the "defaultHardDays" tests below.
 */
const fixed: HardDayClassifier = ({ raw, days }) => {
	const long = longDays(raw.events);
	const due = new Set(
		raw.events
			.filter((e) => e.kind === "deadline")
			.map((e) => localDay(e.startsAt)),
	);
	const out = new Map<string, Set<"long" | "deadline">>();
	for (const d of days) {
		const kinds = new Set<"long" | "deadline">();
		if (long.has(d)) kinds.add("long");
		if (due.has(d)) kinds.add("deadline");
		if (kinds.size) out.set(d, kinds);
	}
	return out;
};
const FIXED = { hardDays: fixed };

test("hard days: delivery on most long Thursdays is a pattern", () => {
	const food = thursdays
		.slice(0, 4)
		.map((d) => buy(d, "delivery", "21:30", { locationType: "home" }));
	const [p, ...rest] = detectHardDayPatterns(
		window(food, [], longThursdays),
		NOW,
		FIXED,
	);
	assert.equal(rest.length, 0);
	assert.ok(p);
	assert.equal(p.key, "long_weekday:thu:delivery");
	assert.equal(p.situation.label, "long Thursdays");
	assert.equal(p.matched, 4);
	assert.equal(p.of, 6);
	// #204: every long Thursday, oldest first; the four newest had delivery.
	assert.deepEqual(
		p.occasions,
		[...thursdays].sort().map((date) => ({
			date,
			happened: thursdays.slice(0, 4).includes(date),
		})),
	);
	assert.equal(p.care?.question, "Want a plan for those days?");
	const sentence = careSentence(p) ?? "";
	assert.equal(
		sentence,
		"Most of your long Thursdays end in food delivery: 4 of the last 6. For next time, you could pack something for those days, or keep an easy meal ready at home.",
	);
	assertKind(sentence);
});

test("hard days: every one of them reads as all, not most", () => {
	const food = thursdays.map((d) => buy(d, "fast_food"));
	const [p] = detectHardDayPatterns(
		window(food, [], longThursdays),
		NOW,
		FIXED,
	);
	assert.match(
		careSentence(p as DetectedPattern) ?? "",
		/^Your last 6 long Thursdays all ended in fast food\./,
	);
});

test("hard days: under the minimum, or on ordinary days, is not a pattern", () => {
	const two = thursdays.slice(0, 2).map((d) => buy(d, "delivery"));
	assert.deepEqual(
		detectHardDayPatterns(window(two, [], longThursdays), NOW, FIXED),
		[],
	);
	// The same Thursdays without classes are not hard days.
	const four = thursdays.slice(0, 4).map((d) => buy(d, "delivery"));
	assert.deepEqual(detectHardDayPatterns(window(four, []), NOW, FIXED), []);
});

test("hard days: the day classification comes in as a parameter", () => {
	// No classes at all, but the caller says Thursdays were heavy for this user.
	const heavy: HardDayClassifier = ({ days }) =>
		new Map(
			days
				.filter((d) => weekdayOf(d) === 4)
				.map((d) => [d, new Set(["long" as const])]),
		);
	const food = thursdays.slice(0, 4).map((d) => buy(d, "delivery"));
	const [p] = detectHardDayPatterns(window(food), NOW, { hardDays: heavy });
	assert.equal(p?.key, "long_weekday:thu:delivery");
	// And a classifier that finds nothing hard finds no pattern.
	assert.deepEqual(
		detectHardDayPatterns(window(food, [], longThursdays), NOW, {
			hardDays: () => new Map(),
		}),
		[],
	);
});

test("hard days: deadline days", () => {
	const dates = backs.map(ago).filter((_, i) => i % 9 === 3);
	const events: RawEvent[] = dates.map((d) => ({
		kind: "deadline",
		title: "Due",
		startsAt: at(d, "23:59"),
		endsAt: at(d, "23:59"),
	}));
	const food = dates.slice(0, 4).map((d) => buy(d, "delivery", "22:10"));
	const [p] = detectHardDayPatterns(window(food, [], events), NOW, FIXED);
	assert.equal(p?.key, "deadline:delivery");
	assert.equal(p?.matched, 4);
	assert.equal(p?.of, 5);
	assert.equal(
		careSentence(p as DetectedPattern),
		"Most of your deadlines end in food delivery: 4 of the last 5. For next time, you could pack something for those days, or keep an easy meal ready at home.",
	);
});

test("D1: a deadline and its eve are one case", () => {
	const raw = window(
		[],
		[],
		["2026-12-03", "2026-12-02", "2026-11-20"].map((d) => ({
			kind: "deadline" as const,
			title: "Due",
			startsAt: at(d, "23:59"),
			endsAt: at(d, "23:59"),
		})),
	);
	// Back-to-back deadlines: the 2nd is its own deadline day, not the 3rd's eve.
	assert.deepEqual(
		deadlineCases(
			[
				"2026-12-03",
				"2026-12-02",
				"2026-12-01",
				"2026-11-20",
				"2026-11-19",
				"2026-11-10",
			],
			raw,
		),
		[
			{ id: "2026-12-03", days: ["2026-12-03"] },
			{ id: "2026-12-02", days: ["2026-12-01", "2026-12-02"] },
			{ id: "2026-11-20", days: ["2026-11-19", "2026-11-20"] },
			// A day the classifier calls a deadline day without a deadline on record.
			{ id: "2026-11-10", days: ["2026-11-10"] },
		],
	);
});

test("D1: the default reading counts each deadline once, a purchase on either day is a hit", () => {
	// Five deadlines on different weekdays; this user's usual days have none.
	const due = [
		"2026-12-03",
		"2026-11-24",
		"2026-11-16",
		"2026-11-11",
		"2026-11-06",
	];
	const deadlines: RawEvent[] = due.map((d) => ({
		kind: "deadline",
		title: "Due",
		startsAt: at(d, "23:59"),
		endsAt: at(d, "23:59"),
	}));
	const events = [...usualWeek(), ...deadlines];
	const classes = defaultHardDays({
		raw: window([], [], events),
		days: backs.map(ago),
	});
	for (const d of due) {
		assert.ok(classes.get(d)?.has("deadline"), d);
		assert.ok(classes.get(shiftDay(d, -1))?.has("deadline"), `eve of ${d}`);
	}
	const food = [
		// Eve only, day only, both days (still one hit), eve only.
		buy(shiftDay("2026-12-03", -1), "delivery", "21:40"),
		buy("2026-11-24", "delivery", "20:15"),
		buy(shiftDay("2026-11-16", -1), "delivery", "22:05"),
		buy("2026-11-16", "delivery", "13:10"),
		buy(shiftDay("2026-11-06", -1), "delivery", "21:00"),
	];
	const [p] = detectHardDayPatterns(window(food, [], events), NOW);
	assert.equal(p?.key, "deadline:delivery");
	assert.equal(p?.of, 5, "five deadlines, not ten days");
	assert.equal(p?.matched, 4);
	assert.equal(p?.evidence.length, 4);
	const both = p?.evidence.find((e) => e.transactions.length === 2);
	assert.equal(both?.date, "2026-11-15", "dated by the case's first purchase");
	// #204: one occasion per deadline, oldest first; a hit is dated as its
	// evidence day, a miss by the deadline itself.
	assert.deepEqual(p?.occasions, [
		{ date: "2026-11-05", happened: true },
		{ date: "2026-11-11", happened: false },
		{ date: "2026-11-15", happened: true },
		{ date: "2026-11-24", happened: true },
		{ date: "2026-12-02", happened: true },
	]);
	assert.equal(
		careSentence(p as DetectedPattern),
		"Most of your deadlines end in food delivery: 4 of the last 5. For next time, you could pack something for those days, or keep an easy meal ready at home.",
	);
});

/** Lessons 09:00–12:00 every weekday, and `heavy` days booked 09:00–20:00 instead. */
const usualWeek = (heavy: string[] = []) =>
	backs
		.map(ago)
		.filter((d) => weekdayOf(d) !== 0 && weekdayOf(d) !== 6)
		.map((d) =>
			heavy.includes(d)
				? lesson(d, "09:00", "20:00")
				: lesson(d, "09:00", "12:00"),
		);

test("defaultHardDays: a long day that comes every week is a usual day for this user", () => {
	// Long Thursdays every week, the same each time: Thursdays are just like that.
	const events = [...usualWeek(), ...longThursdays];
	const classes = defaultHardDays({
		raw: window([], [], events),
		days: backs.map(ago),
	});
	// Only the first Thursdays, before the calendar has enough Thursdays to compare with.
	const longOnes = [...classes]
		.filter(([, k]) => k.has("long"))
		.map(([d]) => d);
	assert.ok(
		longOnes.every((d) => d < ago(21)),
		`late long days: ${longOnes.join()}`,
	);
	const food = thursdays.slice(0, 4).map((d) => buy(d, "delivery", "21:30"));
	assert.deepEqual(
		detectHardDayPatterns(window(food, [], events), NOW).map((p) => p.key),
		[],
	);
});

test("defaultHardDays: delivery on days far heavier than the user's usual is a pattern", () => {
	// Four scattered days much longer than this user's usual 09:00–12:00.
	const heavy = ["2026-12-03", "2026-12-01", "2026-11-25", "2026-11-23"];
	const events = usualWeek(heavy);
	const classes = defaultHardDays({
		raw: window([], [], events),
		days: backs.map(ago),
	});
	for (const d of heavy) assert.ok(classes.get(d)?.has("long"), d);
	assert.equal(classes.get("2026-11-26"), undefined, "a usual Thursday");
	const food = heavy.map((d) => buy(d, "delivery", "21:30"));
	const [p] = detectHardDayPatterns(window(food, [], events), NOW);
	assert.equal(p?.key, "long_day:delivery");
	assert.equal(p?.matched, 4);
	assert.equal(p?.of, 4);
});

test("defaultHardDays: a deadline counts on the day and the day before, only when unusual for the user", () => {
	const due = "2026-11-26"; // a Thursday
	const deadline: RawEvent = {
		kind: "deadline",
		title: "Due",
		startsAt: at(due, "23:59"),
		endsAt: at(due, "23:59"),
	};
	const classes = defaultHardDays({
		raw: window([], [], [...usualWeek(), deadline]),
		days: backs.map(ago),
	});
	assert.deepEqual([...(classes.get(due) ?? [])], ["deadline"]);
	assert.deepEqual([...(classes.get(shiftDay(due, -1)) ?? [])], ["deadline"]);
	assert.equal(classes.get(shiftDay(due, 1)), undefined);
	// A deadline every Thursday is part of this user's usual Thursdays.
	const weekly = thursdays.map((d) => ({
		...deadline,
		startsAt: at(d, "23:59"),
		endsAt: at(d, "23:59"),
	}));
	const usual = defaultHardDays({
		raw: window([], [], [...usualWeek(), ...weekly]),
		days: backs.map(ago),
	});
	assert.equal(usual.get(thursdays[0] as string), undefined);
});

test("isRecurringHardDayHabit matches the kind of day and the category", () => {
	const food = thursdays.slice(0, 4).map((d) => buy(d, "delivery"));
	const habits = detectHardDayPatterns(
		window(food, [], longThursdays),
		NOW,
		FIXED,
	);
	const thursday = "2026-12-10";
	assert.equal(
		isRecurringHardDayHabit({
			category: "delivery",
			date: thursday,
			day: ["long"],
			habits,
		}),
		true,
	);
	// Not a hard day, another weekday, another category, no category.
	for (const input of [
		{ category: "delivery", date: thursday, day: [] },
		{ category: "delivery", date: "2026-12-08", day: ["long" as const] },
		{ category: "fast_food", date: thursday, day: ["long" as const] },
		{ category: null, date: thursday, day: ["long" as const] },
	])
		assert.equal(isRecurringHardDayHabit({ ...input, habits }), false);
	// A situational pattern alone is no hard-day habit.
	assert.equal(
		isRecurringHardDayHabit({
			category: "fast_food",
			date: "2026-12-08",
			day: ["long"],
			habits: [found()],
		}),
		false,
	);
	// Deadline and long-day habits.
	const deadline = found({
		key: "deadline:delivery",
		category: "delivery",
		situation: {
			kind: "deadline",
			weekday: null,
			timeOfDay: null,
			label: "deadline days",
		},
		care: habits[0]?.care,
	});
	assert.equal(
		isRecurringHardDayHabit({
			category: "delivery",
			date: thursday,
			day: ["deadline"],
			habits: [deadline],
		}),
		true,
	);
	assert.equal(
		isRecurringHardDayHabit({
			category: "delivery",
			date: thursday,
			day: ["long"],
			habits: [deadline],
		}),
		false,
	);
});

test("withCare: same key is replaced in place, extras kept over the cap", () => {
	const situational = [
		found({ key: "a:fast_food" }),
		found({ key: "b:coffee", category: "coffee" }),
	];
	const care = {
		kind: "hard_day" as const,
		question: "Q",
		option: { line: "L", source: "idea" as const, sourceNote: "N" },
	};
	const kind = found({ key: "a:fast_food", care });
	const extra = found({ key: "c:delivery", category: "delivery", care });
	assert.deepEqual(
		withCare(situational, [kind, extra], 5).map((p) => [p.key, !!p.care]),
		[
			["a:fast_food", true],
			["b:coffee", false],
			["c:delivery", true],
		],
	);
	assert.deepEqual(
		withCare(situational, [kind, extra], 2).map((p) => p.key),
		["a:fast_food", "c:delivery"],
	);
});

test("detectPatterns carries care patterns, at most MAX_PATTERNS", () => {
	const food = [
		...thursdays.slice(0, 4).map((d) => buy(d, "delivery", "21:30")),
		...training.slice(0, 9).map((d) => buy(d, "fast_food")),
	];
	const { patterns } = detectPatterns(
		window(food, training, longThursdays),
		NOW,
		FIXED,
	);
	assert.ok(patterns.length <= MAX_PATTERNS);
	const keys = patterns.filter((p) => p.care).map((p) => p.key);
	assert.ok(keys.includes("long_weekday:thu:delivery"), keys.join());
	assert.ok(keys.includes("gym_day:fast_food"), keys.join());
});

test("the goal path drafts a Swap for training-day patterns", () => {
	const draft = swapDraft({
		category: "fast_food",
		situation: {
			kind: "gym_day",
			weekday: null,
			timeOfDay: null,
			label: "training days",
		},
	});
	assert.equal(draft.type, "swap");
	if (draft.type !== "swap") return;
	assert.equal(draft.situation, "training days");
	// In words since #94; the score matches them to the same category.
	assert.equal(draft.avoid, "fast food");
	assert.equal(
		draft.originalWords,
		"On training days, I'd like to choose groceries over fast food.",
	);
});
