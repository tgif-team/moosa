import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "@moosa/db";
import {
	patternEvidenceDaySchema,
	patternSituationSchema,
} from "@moosa/shared";
import { careSentence } from "../../src/lib/patterns/care";
import { detectPatterns } from "../../src/lib/patterns/detect";
import { shopOf, streakOf, windowOf } from "../../src/lib/patterns/rhythm";
import { localDay, shiftDay, weekdayOf } from "../../src/lib/patterns/similar";
import type {
	RawEvent,
	RawTransaction,
	RawWindow,
} from "../../src/lib/review/load";

// Saturday 5 December 2026; Tuesdays before it: 12-01, 11-24, 11-17, ...
const NOW = new Date("2026-12-05T10:00:00+01:00");
const TODAY = "2026-12-05";
const ago = (back: number) => shiftDay(TODAY, -back);
const backs = Array.from({ length: 42 }, (_, i) => i + 1);
const tuesdays = backs.map(ago).filter((d) => weekdayOf(d) === 2);
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

let n = 0;
const buy = (
	date: string,
	category: string | null,
	time = "17:20",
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

/** Something on the first day, so that all 42 days are on record. */
const anchor = () => buy(ago(42), "other", "12:00");

const lesson = (date: string, from: string, to: string): RawEvent => ({
	kind: "class",
	title: "Class",
	startsAt: at(date, from),
	endsAt: at(date, to),
});
const deadline = (date: string): RawEvent => ({
	kind: "deadline",
	title: "Due",
	startsAt: at(date, "23:59"),
	endsAt: at(date, "23:59"),
});

const window = (
	transactions: RawTransaction[],
	events: RawEvent[] = [],
	workouts: string[] = [],
): RawWindow => ({
	transactions: [anchor(), ...transactions],
	events,
	workouts: workouts.map((d) => ({ startedAt: at(d, "17:30") })),
	goals: [],
	reflections: [],
});

const detect = (w: RawWindow) => detectPatterns(w, NOW);
const keys = (w: RawWindow) => detect(w).patterns.map((p) => p.key);

function personaWindow(now: Date): RawWindow {
	const persona = buildPersona(now);
	return {
		transactions: persona.transactions.map(({ money, ...t }) => ({
			...t,
			amount: money.amount,
			currency: money.currency,
			occurredAt: new Date(t.occurredAt),
		})),
		events: persona.calendarEvents.map((e) => ({
			...e,
			startsAt: new Date(e.startsAt),
			endsAt: new Date(e.endsAt),
		})),
		workouts: persona.workouts.map((w) => ({
			startedAt: new Date(w.startedAt),
		})),
		goals: [],
		reflections: [],
	};
}

for (const date of [
	"2026-12-05",
	"2026-12-06",
	"2026-12-07",
	"2026-12-02",
	"2026-10-31",
	"2027-02-14",
	"2026-04-08",
]) {
	test(`persona on ${date}: the planted long-Tuesday pattern`, () => {
		const now = new Date(`${date}T10:00:00Z`);
		const w = personaWindow(now);
		const { patterns, learning } = detectPatterns(w, now);
		assert.equal(learning, false);
		const found = patterns.find((p) => p.category === "fast_food");
		assert.ok(found);
		assert.equal(found.key, "long_weekday:tue:fast_food");
		assert.deepEqual(found.situation, {
			kind: "long_weekday",
			weekday: "tue",
			timeOfDay: null,
			label: "long Tuesdays",
		});
		assert.equal(found.matched, 5);
		assert.equal(found.of, 6);
		assert.match(found.typicalTime ?? "", /^17:2\d$/);
		assert.deepEqual(
			found.evidence.map((e) => e.date),
			w.transactions
				.filter(
					(t) =>
						t.category === "fast_food" &&
						weekdayOf(localDay(t.occurredAt)) === 2,
				)
				.map((t) => localDay(t.occurredAt))
				.reverse(),
		);
		for (const e of found.evidence) patternEvidenceDaySchema.parse(e);
		patternSituationSchema.parse(found.situation);
		// #272: one shop, the latest five Tuesdays in a row, due Tuesday ~17:25.
		assert.equal(shopOf(found.evidence), "Burger King");
		assert.equal(streakOf(found.occasions), 5);
		assert.equal(windowOf(found.situation, found.typicalTime)?.weekday, "tue");

		// The other planted habit, and no everyday one.
		assert.ok(patterns.some((p) => p.key === "deadline:delivery"));
		for (const p of patterns) {
			assert.ok(
				["fast_food", "delivery", "bars", "groceries", "transport"].includes(
					p.category,
				),
				p.key,
			);
			assert.notEqual(p.category, "canteen");
		}
	});
}

test("persona on the demo date: exactly the planted patterns", () => {
	// Three situational ones, then the #145 care ones: delivery after Sunday
	// training, delivery on deadlines (the day or its eve, D1), fast food on
	// days far heavier than usual.
	assert.deepEqual(
		detectPatterns(personaWindow(NOW), NOW).patterns.map((p) => p.key),
		[
			"weekday:sat:bars",
			"long_weekday:tue:fast_food",
			"gym_day:delivery",
			"deadline:delivery",
			"long_day:fast_food",
		],
	);
});

test("persona on Sun 6 Dec (the demo): the care patterns, credit first", () => {
	const now = new Date("2026-12-06T10:00:00+01:00");
	const care = detectPatterns(personaWindow(now), now).patterns.flatMap(
		(p) => careSentence(p) ?? [],
	);
	assert.deepEqual(care, [
		"You trained on 5 days in the last 6 weeks and ordered food delivery on 4 of them. Going counts. For next time, you could pack something to eat for after training.",
		"Your last 4 deadlines all ended in food delivery. For next time, you could pack something for those days, or keep an easy meal ready at home.",
		"Most of your long days end in fast food: 6 of the last 8. For next time, Tesco Expressz Kálvin tér near campus has a ready baguette for about 1 199 Ft, around 5 minutes' walk from campus.",
	]);
});

test("a quiet user gets an empty list", () => {
	// Lunch at about the same time every day, a coffee now and then.
	const transactions = backs.flatMap((b) => [
		buy(ago(b), "canteen", "12:30"),
		...(b % 4 === 0 ? [buy(ago(b), "coffee", "09:00")] : []),
	]);
	assert.deepEqual(detect(window(transactions)), {
		patterns: [],
		learning: false,
	});
});

test("an everyday habit on school days is not a pattern", () => {
	const school = backs.map(ago).filter((d) => ![0, 6].includes(weekdayOf(d)));
	const events = school.map((d) =>
		weekdayOf(d) === 2
			? lesson(d, "08:00", "17:00")
			: lesson(d, "10:00", "12:00"),
	);
	const transactions = school
		.filter((d) => weekdayOf(d) !== 2)
		.map((d) => buy(d, "canteen", "13:00"));
	const gym = school.filter((d) => [1, 3, 5].includes(weekdayOf(d)));
	assert.deepEqual(keys(window(transactions, events, gym)), []);
});

test("support: 3 cases and 60% are the floor", () => {
	const events = [1, 6, 11, 16, 21].map((b) => deadline(ago(b)));
	const on = (backsUsed: number[]) =>
		window(
			backsUsed.map((b) => buy(ago(b), "delivery")),
			events,
		);
	assert.deepEqual(keys(on([1, 6])), []);
	const [found] = detect(on([1, 6, 11])).patterns;
	assert.equal(found?.matched, 3);
	assert.equal(found?.of, 5);
	// 3 of 6 is 50%.
	const six = [...events, deadline(ago(26))];
	assert.deepEqual(
		keys(
			window(
				[1, 6, 11].map((b) => buy(ago(b), "delivery")),
				six,
			),
		),
		[],
	);
	// 2 of 2 is too few, however sure.
	assert.deepEqual(
		keys(
			window(
				[1, 6].map((b) => buy(ago(b), "delivery")),
				events.slice(0, 2),
			),
		),
		[],
	);
});

test("today and anything older than 42 days are ignored", () => {
	const old = [TODAY, ago(43), ago(50)];
	const w = window(
		[...old, ago(1), ago(6)].map((d) => buy(d, "delivery")),
		[...old, ago(1), ago(6)].map(deadline),
	);
	assert.deepEqual(keys(w), []);
});

test("costs: median per matched day, per week covered, one currency", () => {
	const days = [1, 6, 11].map(ago);
	const [found] = detect(
		window(
			[
				buy(days[0] as string, "delivery", "20:00", { amount: "1000" }),
				buy(days[0] as string, "delivery", "19:00", { amount: "1000" }),
				buy(days[1] as string, "delivery", "20:00", { amount: "5000" }),
				buy(days[2] as string, "delivery", "20:00", { amount: "5000" }),
				buy(days[2] as string, "delivery", "21:00", {
					amount: "9",
					currency: "EUR",
				}),
				// Refunds are not spending.
				buy(ago(16), "delivery", "20:00", { amount: "-5000" }),
			],
			days.map(deadline),
		),
	).patterns;
	assert.deepEqual(found?.usualCost, { amount: "5000", currency: "HUF" });
	// 12 000 Ft over 6 weeks.
	assert.deepEqual(found?.weeklyCost, { amount: "2000", currency: "HUF" });
	assert.deepEqual(
		found?.evidence.map((e) => e.date),
		days,
	);
	assert.deepEqual(
		found?.evidence[0]?.transactions.map((t) => t.occurredAt),
		[
			at(days[0] as string, "19:00").toISOString(),
			at(days[0] as string, "20:00").toISOString(),
		],
	);
});

test("fixed costs, uncategorised and other are never an outcome", () => {
	const days = [1, 6, 11].map(ago);
	for (const extra of [
		{ category: null },
		{ category: "other" },
		{ category: "dont_remember" },
		{ category: "subscription" },
		{ category: "entertainment", merchantRaw: "NETFLIX.COM" },
	]) {
		const w = window(
			days.map((d) => buy(d, null, "20:00", extra)),
			days.map(deadline),
		);
		assert.deepEqual(keys(w), [], JSON.stringify(extra));
	}
});

const timed = (dateOnly: boolean) =>
	window(
		backs
			.filter((b) => b % 3 !== 0)
			.map((b) => buy(ago(b), "delivery", "20:00", { dateOnly })),
	);

test("most evenings is a time-of-day pattern", () => {
	const [found] = detect(timed(false)).patterns;
	assert.equal(found?.key, "time_of_day:evening:delivery");
	assert.equal(found?.situation.label, "evenings");
	assert.equal(found?.matched, 28);
	assert.equal(found?.of, 42);
	assert.equal(found?.typicalTime, "20:00");
});

test("date-only rows never make a time situation", () => {
	assert.deepEqual(keys(timed(true)), []);
});

test("date-only rows still count for a day, without a typical time", () => {
	const days = [1, 6, 11].map(ago);
	const [found] = detect(
		window(
			days.map((d) => buy(d, "delivery", "12:00", { dateOnly: true })),
			days.map(deadline),
		),
	).patterns;
	assert.equal(found?.key, "deadline:delivery");
	assert.equal(found?.typicalTime, null);
});

test("a long gap without food, then delivery", () => {
	const days = [1, 6, 11, 16].map(ago);
	const rows = (dateOnly: boolean) =>
		days.flatMap((d) => [
			buy(d, "restaurant", "09:00", { dateOnly }),
			buy(d, "delivery", "21:00"),
		]);
	// Elsewhere restaurant breakfasts are followed by lunch, so no gap.
	const other = [2, 7, 12].flatMap((b) => [
		buy(ago(b), "restaurant", "11:00"),
		buy(ago(b), "groceries", "16:00"),
		buy(ago(b), "groceries", "20:00"),
	]);
	const [found] = detect(window([...rows(false), ...other])).patterns;
	assert.equal(found?.key, "long_since_food:delivery");
	assert.equal(found?.matched, 4);
	assert.ok(
		!keys(window([...rows(true), ...other])).some((k) =>
			k.startsWith("long_since_food"),
		),
	);
});

test("one pattern per category, the more specific situation on a tie", () => {
	// Long days are exactly the Tuesdays.
	const events = tuesdays.map((d) => lesson(d, "08:00", "17:00"));
	const w = window(
		tuesdays.map((d) => buy(d, "fast_food")),
		events,
	);
	assert.deepEqual(keys(w), ["long_weekday:tue:fast_food"]);
});

test("learning while there is under three weeks of purchases", () => {
	const short = (oldest: number): RawWindow => ({
		...window([]),
		transactions: [1, 8, 15, oldest].map((b) => buy(ago(b), "delivery")),
		events: [1, 8, 15].map((b) => deadline(ago(b))),
	});
	assert.deepEqual(detect(short(20)), { patterns: [], learning: true });
	assert.equal(detect(short(21)).learning, false);
	assert.deepEqual(detect({ ...window([]), transactions: [] }), {
		patterns: [],
		learning: true,
	});
});

// Measured at MAX_CHANCE 0.01: 21 of these 100 users get a pattern (7 at the
// stricter 0.002, which also hid real ones); 24 by #239, with or without the
// life situations (LIFE_MAX_CHANCE). This guards against it growing.
test("random spending looks like a pattern for at most one user in four", () => {
	const persona = personaWindow(NOW);
	let seed = 1;
	// Park-Miller: deterministic, so this test cannot flake.
	const rand = () => {
		seed = (seed * 48271) % 2147483647;
		return seed / 2147483647;
	};
	let withPattern = 0;
	for (let user = 0; user < 100; user++) {
		const transactions = backs.flatMap((b) =>
			["fast_food", "delivery", "coffee", "shopping", "bars"]
				.filter(() => rand() < 0.3)
				.map((category) =>
					buy(ago(b), category, rand() < 0.5 ? "10:00" : "19:00"),
				),
		);
		const w = { ...persona, transactions };
		if (detect(w).patterns.length) withPattern++;
	}
	assert.ok(withPattern <= 25, `${withPattern} of 100`);
});

test("4 of the last 5 long Tuesdays survives buying it now and then", () => {
	const longTuesdays = tuesdays.slice(0, 5);
	const events = longTuesdays.map((d) => lesson(d, "08:00", "17:00"));
	// 6 of the 37 other days: about one day in six.
	const elsewhere = [2, 9, 16, 20, 27, 34].map(ago);
	const [found] = detect(
		window(
			[
				...[...longTuesdays.slice(0, 4), ...elsewhere].map((d) =>
					buy(d, "fast_food"),
				),
				// Something every day, so that every day is on record.
				...backs.map((b) => buy(ago(b), "canteen", "12:30")),
			],
			events,
		),
	).patterns;
	assert.equal(found?.key, "long_weekday:tue:fast_food");
	assert.deepEqual([found?.matched, found?.of], [4, 5]);
});

test("occasions (#204): every case day, oldest first, with whether it happened", () => {
	const longTuesdays = tuesdays.slice(0, 5);
	const events = longTuesdays.map((d) => lesson(d, "08:00", "17:00"));
	// Skipped on the second newest long Tuesday.
	const skipped = longTuesdays[1] as string;
	const [found] = detect(
		window(
			[
				...longTuesdays
					.filter((d) => d !== skipped)
					.map((d) => buy(d, "fast_food")),
				...backs.map((b) => buy(ago(b), "canteen", "12:30")),
			],
			events,
		),
	).patterns;
	assert.equal(found?.key, "long_weekday:tue:fast_food");
	assert.deepEqual(
		found?.occasions,
		[...longTuesdays]
			.reverse()
			.map((date) => ({ date, happened: date !== skipped })),
	);
	assert.equal(found?.occasions.length, found?.of);
	assert.equal(
		found?.occasions.filter((o) => o.happened).length,
		found?.matched,
	);
	// The days it happened are the evidence days.
	assert.deepEqual(
		found?.occasions
			.filter((o) => o.happened)
			.map((o) => o.date)
			.reverse(),
		found?.evidence.map((e) => e.date),
	);
});

test("occasions (#204): on the demo persona every pattern has one per case", () => {
	for (const date of ["2026-12-05", "2026-12-06"]) {
		const now = new Date(`${date}T10:00:00Z`);
		const { patterns } = detectPatterns(personaWindow(now), now);
		assert.ok(patterns.length);
		for (const p of patterns) {
			const dates = p.occasions.map((o) => o.date);
			assert.equal(p.occasions.length, p.of, p.key);
			assert.deepEqual(dates, [...dates].sort(), `${p.key} oldest first`);
			assert.equal(new Set(dates).size, dates.length, `${p.key} no repeats`);
			assert.deepEqual(
				p.occasions.filter((o) => o.happened).map((o) => o.date),
				p.evidence.map((e) => e.date).sort(),
				`${p.key} happened on its evidence days`,
			);
		}
	}
});
