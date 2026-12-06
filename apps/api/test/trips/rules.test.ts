import assert from "node:assert/strict";
import { test } from "node:test";
import type { TripLine } from "@moosa/shared";
import {
	actualsOf,
	forecastLines,
	forecastTotal,
	kindFromWords,
	learnedLine,
	lineFor,
	ratiosFrom,
	spanOf,
} from "../../src/lib/trips/forecast";
import { kindOf } from "../../src/lib/trips/kind";
import {
	bucketPace,
	matchTrip,
	offerPerDay,
	type Purchase,
	perDayOf,
	phaseOf,
	setAsideCents,
} from "../../src/lib/trips/rules";

test("the kind comes from the title's words, accents and case aside", () => {
	assert.equal(kindFromWords("Skiing, Jasná"), "ski");
	assert.equal(kindFromWords("Síelés a Mátrában"), "ski");
	assert.equal(kindFromWords("Balaton weekend"), "beach");
	assert.equal(kindFromWords("Sziget"), "festival");
	assert.equal(kindFromWords("Weekend in Vienna"), "city");
	assert.equal(kindFromWords("Nagymama"), null);
});

test("the model is only asked when words miss and the switch is on", async () => {
	let asked = 0;
	const client = (async () => {
		asked++;
		return { kind: "city" };
	}) as never;
	const deps = { client, isLive: () => true };
	assert.equal(
		await kindOf("Ski weekend", { aiAllowed: true, names: [] }, deps),
		"ski",
	);
	assert.equal(
		await kindOf("Nagymama", { aiAllowed: false, names: [] }, deps),
		"other",
	);
	assert.equal(asked, 0);
	assert.equal(
		await kindOf("Nagymama", { aiAllowed: true, names: [] }, deps),
		"city",
	);
	assert.equal(asked, 1);
});

test("the model sees the title with people's names masked", async () => {
	let seen = "";
	const client = (async (opts: { input: { title: string } }) => {
		seen = opts.input.title;
		return { kind: "other" };
	}) as never;
	await kindOf(
		"Weekend with Kovács Anna",
		{ aiAllowed: true, names: ["Kovács Anna"] },
		{ client, isLive: () => true },
	);
	assert.ok(!seen.includes("Anna"), seen);
	assert.ok(seen.includes("someone"), seen);
});

test("a ski weekend forecasts travel, stay, food and the lift pass", () => {
	const lines = forecastLines({
		kind: "ski",
		from: "2027-01-15",
		to: "2027-01-17",
		currency: "HUF",
		usualDay: 5_000,
	});
	assert.deepEqual(
		lines.map((l) => [l.key, l.amount]),
		[
			["travel", 16_000],
			["stay", 32_000],
			["food", 22_500],
			["pass", 36_000],
		],
	);
	assert.equal(lines[1]?.basis, "2 nights × 16 000 Ft");
	assert.equal(lines[2]?.basis, "3 days × 7 500 Ft, your usual day × 1.5");
	assert.equal(lines[3]?.basis, "2 days × 18 000 Ft");
	assert.equal(forecastTotal(lines), 106_500);
});

test("with no history, food is a default; a day trip has no stay", () => {
	const lines = forecastLines({
		kind: "other",
		from: "2027-01-15",
		to: "2027-01-15",
		currency: "HUF",
		usualDay: null,
	});
	assert.deepEqual(
		lines.map((l) => l.key),
		["travel", "food", "extras"],
	);
	assert.equal(lines.find((l) => l.key === "food")?.amount, 7_000);
});

test("lines past trips ran over are raised, inside bounds; the user's own lines don't teach", () => {
	const line = (
		key: TripLine["key"],
		amount: number,
		edited = false,
	): TripLine => ({
		key,
		label: key,
		amount,
		basis: null,
		edited,
	});
	const ratios = ratiosFrom([
		{
			lines: [line("food", 10_000), line("stay", 20_000, true)],
			actual: [
				{ key: "food", label: "Food", forecast: 10_000, actual: 14_000 },
				{ key: "stay", label: "Stay", forecast: 20_000, actual: 40_000 },
			],
		},
	]);
	assert.deepEqual(ratios, { food: 1.4 });
	const big = ratiosFrom([
		{
			lines: [line("food", 10_000)],
			actual: [
				{ key: "food", label: "Food", forecast: 10_000, actual: 50_000 },
			],
		},
	]);
	assert.deepEqual(big, { food: 1.5 });
	const raised = forecastLines({
		kind: "beach",
		from: "2027-06-05",
		to: "2027-06-06",
		currency: "HUF",
		usualDay: 4_000,
		ratios,
	});
	const food = raised.find((l) => l.key === "food");
	assert.equal(food?.amount, 17_000);
	assert.match(food?.basis ?? "", /raised from your last trips/);
	// Every "N × X Ft" basis adds up to its amount, ratio or not.
	for (const l of forecastLines({
		kind: "city",
		from: "2027-06-05",
		to: "2027-06-07",
		currency: "HUF",
		usualDay: 4_000,
		ratios: { extras: 0.7, stay: 1.3, food: 1.4 },
	})) {
		const m = l.basis?.match(/^(\d+) (?:days?|nights?) × ([\d ]+) Ft/);
		if (m)
			assert.equal(
				Number(m[1]) * Number(m[2]?.replace(/ /g, "")),
				l.amount,
				l.basis ?? "",
			);
	}
});

test("spans count both days", () => {
	assert.deepEqual(spanOf("2027-01-15", "2027-01-17"), { days: 3, nights: 2 });
	assert.deepEqual(spanOf("2027-01-15", "2027-01-15"), { days: 1, nights: 0 });
});

test("purchases go to the line their words or category say", () => {
	const keys = ["travel", "stay", "food", "pass"] as const;
	assert.equal(
		lineFor({ title: "Hotel Grand Jasná", category: "other" }, keys),
		"stay",
	);
	assert.equal(
		lineFor({ title: "Jasná lift", category: "entertainment" }, keys),
		"pass",
	);
	assert.equal(
		lineFor({ title: "MÁV", category: "transport" }, keys),
		"travel",
	);
	assert.equal(
		lineFor({ title: "Koliba", category: "restaurant" }, keys),
		"food",
	);
	assert.equal(
		lineFor({ title: "Sport shop", category: "shopping" }, keys),
		"pass",
	);
	assert.equal(
		lineFor({ title: "Sport shop", category: "shopping" }, [
			"travel",
			"food",
			"extras",
		]),
		"extras",
	);
});

const buy = (p: Partial<Purchase> & { id: string; day: string }): Purchase => ({
	title: "Shop",
	amount: 2_000,
	category: "shopping",
	occurredAt: `${p.day}T10:00:00.000Z`,
	fixedCost: false,
	...p,
});

test("purchases on the trip's days count, bills and transfers don't, 'Not the trip' sticks", () => {
	const { purchases, asks } = matchTrip({
		from: "2027-01-15",
		to: "2027-01-17",
		keys: ["travel", "stay", "food", "pass"],
		currency: "HUF",
		purchases: [
			buy({ id: "lunch", day: "2027-01-15", category: "restaurant" }),
			buy({ id: "rent", day: "2027-01-15", category: "rent", amount: 90_000 }),
			buy({ id: "netflix", day: "2027-01-16", fixedCost: true }),
			buy({ id: "friend", day: "2027-01-16", category: "transfer" }),
			buy({ id: "bar", day: "2027-01-16", category: "bars" }),
			buy({ id: "after", day: "2027-01-18" }),
			buy({
				id: "hotel",
				day: "2026-12-10",
				title: "Booking.com Hotel",
				amount: 32_000,
				category: "other",
			}),
			buy({
				id: "tram",
				day: "2026-12-11",
				title: "BKK",
				amount: 4_000,
				category: "transport",
			}),
			buy({
				id: "train",
				day: "2026-12-12",
				title: "MÁV jegy",
				amount: 9_000,
				category: "transport",
			}),
			buy({
				id: "tesco",
				day: "2026-12-12",
				title: "Tesco",
				amount: 9_000,
				category: "groceries",
			}),
		],
		answers: new Map([["bar", "out"]]),
	});
	assert.deepEqual(
		purchases.map((p) => [p.id, p.auto]),
		[["lunch", true]],
	);
	assert.deepEqual(asks.map((p) => p.id).sort(), ["hotel", "train"]);
});

test("a booking that belongs to another trip is never asked about", () => {
	const { asks } = matchTrip({
		from: "2027-01-15",
		to: "2027-01-17",
		keys: ["travel", "stay", "food", "pass"],
		currency: "HUF",
		purchases: [
			buy({
				id: "balaton-train",
				day: "2026-11-14",
				title: "MÁV",
				amount: 5_980,
				category: "transport",
			}),
			buy({
				id: "house",
				day: "2026-11-16",
				title: "Balaton house",
				amount: 18_000,
				category: "other",
			}),
			buy({
				id: "hotel",
				day: "2026-12-10",
				title: "Booking.com",
				amount: 32_000,
				category: "other",
			}),
		],
		answers: new Map(),
		others: {
			spans: [{ from: "2026-11-14", to: "2026-11-15" }],
			taken: new Set(["house"]),
		},
	});
	assert.deepEqual(
		asks.map((p) => p.id),
		["hotel"],
	);
});

test("a purchase said to be part of the trip counts wherever it is", () => {
	const { purchases, asks } = matchTrip({
		from: "2027-01-15",
		to: "2027-01-17",
		keys: ["travel", "stay", "food", "pass"],
		currency: "HUF",
		purchases: [
			buy({
				id: "hotel",
				day: "2026-12-10",
				title: "Booking.com",
				amount: 32_000,
				category: "other",
			}),
			buy({
				id: "house",
				day: "2026-12-01",
				title: "Kiss Ádám",
				amount: 18_000,
				category: "transfer",
			}),
		],
		answers: new Map([
			["hotel", "in"],
			["house", "in"],
		]),
	});
	assert.deepEqual(
		purchases.map((p) => [p.id, p.line, p.auto]),
		[
			["house", "pass", false],
			["hotel", "stay", false],
		],
	);
	assert.equal(asks.length, 0);
});

test("the bucket offer spreads the forecast over the days left, rounded up", () => {
	assert.equal(offerPerDay(99_000, "2026-12-06", "2027-01-15", "HUF"), 2_500);
	assert.equal(offerPerDay(99_000, "2027-01-15", "2027-01-15", "HUF"), null);
});

test("the bucket's pace and whether it keeps up", () => {
	const base = {
		target: 40_000,
		started: "2026-12-01",
		from: "2027-01-10",
		currency: "HUF",
	};
	assert.deepEqual(bucketPace({ ...base, putAside: 0, today: "2026-12-01" }), {
		perDay: 1_000,
		onTrack: true,
	});
	assert.deepEqual(bucketPace({ ...base, putAside: 0, today: "2026-12-11" }), {
		perDay: 1_400,
		onTrack: false,
	});
	assert.equal(
		bucketPace({ ...base, putAside: 10_000, today: "2026-12-11" }).onTrack,
		true,
	);
	assert.deepEqual(
		bucketPace({ ...base, putAside: 40_000, today: "2027-01-10" }),
		{
			perDay: 0,
			onTrack: true,
		},
	);
});

test("what the trip takes from safe to spend matches #270's saving share", () => {
	// 99 000 Ft by 15 Jan, 40 days away; payday in 27 days.
	const share = setAsideCents(9_900_000, "2026-12-06", "2027-01-15", 27);
	assert.equal(share, 6_682_500);
	assert.equal(perDayOf(11_000_000 - share, 27), 1_599);
	assert.equal(setAsideCents(9_900_000, "2027-01-15", "2027-01-15", 27), 0);
});

test("phase by today", () => {
	assert.equal(phaseOf("2027-01-14", "2027-01-15", "2027-01-17"), "ahead");
	assert.equal(phaseOf("2027-01-17", "2027-01-15", "2027-01-17"), "on");
	assert.equal(phaseOf("2027-01-18", "2027-01-15", "2027-01-17"), "after");
});

test("forecast against actual, and the one line Moosa learns", () => {
	const lines: TripLine[] = [
		{
			key: "travel",
			label: "Travel",
			amount: 16_000,
			basis: null,
			edited: false,
		},
		{ key: "food", label: "Food", amount: 15_000, basis: null, edited: false },
	];
	const actual = actualsOf(lines, [
		{ amount: 14_500, line: "travel" },
		{ amount: 12_000, line: "food" },
		{ amount: 9_300, line: "food" },
	]);
	assert.deepEqual(
		actual.map((a) => [a.key, a.forecast, a.actual]),
		[
			["travel", 16_000, 14_500],
			["food", 15_000, 21_300],
		],
	);
	assert.equal(
		learnedLine(actual, "HUF"),
		"Food ran 6 300 Ft over. Moosa plans for it next trip.",
	);
	assert.equal(
		learnedLine(
			[{ key: "food", label: "Food", forecast: 15_000, actual: 15_500 }],
			"HUF",
		),
		"Close to the forecast. Moosa keeps it for next time.",
	);
	assert.equal(
		learnedLine(
			[{ key: "food", label: "Food", forecast: 15_000, actual: 0 }],
			"HUF",
		),
		"Food came in 15 000 Ft under. Moosa plans for it next trip.",
	);
});

test("trip days are planned exceptions for the score, calendar ones first", async () => {
	const { tripExceptionDays, withTripDays } = await import(
		"../../src/lib/trips/score-days"
	);
	const days = tripExceptionDays([
		{ from: "2027-02-12", to: "2027-02-14", forecast: 86_000 },
	]);
	assert.deepEqual(
		days.map((d) => [d.date, d.label, d.expectedExtra]),
		[
			["2027-02-12", "trip", 28_667],
			["2027-02-13", "trip", 28_667],
			["2027-02-14", "trip", 28_667],
		],
	);
	const merged = withTripDays(
		[{ date: "2027-02-13", label: "birthday" }],
		days,
	);
	assert.deepEqual(
		merged.map((d) => [d.date, d.label]),
		[
			["2027-02-12", "trip"],
			["2027-02-13", "birthday"],
			["2027-02-14", "trip"],
		],
	);
	assert.deepEqual(withTripDays([], undefined), []);
});
