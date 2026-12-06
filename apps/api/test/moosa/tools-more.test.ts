import assert from "node:assert/strict";
import { test } from "node:test";
import type { DayPlan, Trip, TripSummary } from "@moosa/shared";
import type { AskPack, AskRefs } from "../../src/lib/moosa/ask";
import {
	HOW_MUCH,
	type MoreDeps,
	moreReadTools,
	moreWriteTools,
	NO_STEP,
	WHICH_TRIP,
} from "../../src/lib/moosa/tools/more";
import type { ToolCtx } from "../../src/lib/moosa/tools/types";

const today = "2026-12-06";
const T1 = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222222";
const P1 = "33333333-3333-4333-8333-333333333333";

const ctxOf = (over: Partial<ToolCtx> = {}): ToolCtx => ({
	userId: "u1",
	at: new Date("2026-12-06T10:00:00Z"),
	today,
	lang: "en",
	calendar: true,
	question: "q",
	history: [],
	pack: { told: [] } as unknown as AskPack,
	refs: {
		purchases: new Map([["p1", { id: P1, title: "Bar · 4 200 Ft · Friday" }]]),
		goals: new Map(),
		patterns: new Map(),
		told: new Map(),
	} as AskRefs,
	...over,
});

const summary = (over: Partial<TripSummary> = {}): TripSummary => ({
	id: T1,
	title: "Skiing with Anna",
	kind: "ski",
	from: "2027-02-14",
	to: "2027-02-16",
	days: 3,
	nights: 2,
	currency: "HUF",
	phase: "ahead",
	daysAway: 70,
	forecast: 86000,
	spent: 0,
	bucket: null,
	...over,
});

const trip = (over: Partial<Trip> = {}): Trip => ({
	...summary(),
	lines: [
		{
			key: "stay",
			label: "Stay",
			amount: 32000,
			basis: "2 nights × 16 000 Ft",
			edited: false,
		},
	],
	month: null,
	bucketOffer: { perDay: 1300 },
	purchases: [],
	asks: [],
	actual: null,
	learned: null,
	...over,
});

const step = (over: Record<string, unknown> = {}) => ({
	id: S1,
	answer: "try" as const,
	step: { kind: "free", text: "pack lunch", contributor: null },
	text: "Pack lunch",
	forDate: "2026-12-05",
	outcome: null,
	reason: null,
	...over,
});

const deps = (over: Partial<MoreDeps> = {}): Partial<MoreDeps> => ({
	steps: (async () => []) as unknown as MoreDeps["steps"],
	balance: async () => null,
	safe: (async () => null) as unknown as MoreDeps["safe"],
	plan: async () => {
		throw new Error("no plan");
	},
	trips: async () => [summary()],
	trip: async () => trip(),
	people: async () => ["Kovács Anna"],
	...over,
});

const read = (name: string, over: Partial<MoreDeps> = {}) => {
	const t = moreReadTools(deps(over)).find((x) => x.name === name);
	assert.ok(t, name);
	return (args: Record<string, unknown>, ctx = ctxOf()) =>
		t.run(t.args.parse(args), ctx);
};

const write = (name: string, over: Partial<MoreDeps> = {}) => {
	const t = moreWriteTools(deps(over)).find((x) => x.name === name);
	assert.ok(t, name);
	return (args: Record<string, unknown>, ctx = ctxOf()) =>
		t.card(t.args.parse(args), ctx);
};

test("the tools are named and described", () => {
	assert.deepEqual(
		moreReadTools(deps()).map((t) => t.name),
		["steps", "balance", "day_plan", "trips"],
	);
	assert.deepEqual(
		moreWriteTools(deps()).map((t) => t.name),
		[
			"calendar_add",
			"step_done",
			"balance_set",
			"plan_trip",
			"start_bucket",
			"change_trip_line",
			"trip_purchase",
		],
	);
});

test("steps gives one line per answered step", async () => {
	const out = (await read("steps", {
		steps: (async () => [
			step({ outcome: "kept" }),
		]) as unknown as MoreDeps["steps"],
	})({})) as { count: number; steps: string[] };
	assert.equal(out.count, 1);
	assert.match(out.steps[0] as string, /^You said you'd .* You did it\.$/);
});

test("balance says there is none, or gives it with safe to spend", async () => {
	assert.ok("none" in (await read("balance")({})));
	const out = await read("balance", {
		balance: async () => ({
			balance: { amount: "184200", currency: "HUF" },
			from: "the bank",
			asOf: "2026-12-06",
		}),
		safe: (async () => ({
			perDay: { amount: "5200", currency: "HUF" },
			left: { amount: "130000", currency: "HUF" },
			days: 25,
			until: "2026-12-31T00:00:00.000Z",
			untilPayday: false,
			parts: [],
		})) as unknown as MoreDeps["safe"],
	})({});
	assert.deepEqual(out, {
		balance: { amount: "184200", currency: "HUF" },
		from: "the bank",
		asOf: "2026-12-06",
		safeToSpendPerDay: { amount: "5200", currency: "HUF" },
		leftInAll: { amount: "130000", currency: "HUF" },
		daysLeft: 25,
		until: "the end of the month",
	});
});

const plan = {
	date: "2026-12-08",
	when: "ahead",
	set: false,
	items: [
		{
			id: "event:1",
			eventId: "1",
			title: "Dinner with Anna",
			startMin: 1140,
			endMin: 1260,
			source: "calendar",
			estimate: {},
			expected: { amount: "6000", currency: "HUF" },
			yours: false,
			goalIds: [],
			actual: null,
		},
	],
	rest: { amount: "3000", currency: "HUF" },
	expected: { amount: "9000", currency: "HUF" },
	room: { kind: "balance", amount: { amount: "5200", currency: "HUF" } },
	goals: [],
	suggestion: null,
	intentions: [],
	spent: null,
	conclusion: null,
	told: [{ id: S1, words: "secret words" }],
} as unknown as DayPlan;

test("day_plan masks names, leaves told lines out and obeys the calendar switch", async () => {
	const out = await read("day_plan", { plan: async () => plan })({
		date: "2026-12-08",
	});
	const text = JSON.stringify(out);
	assert.ok(!/anna/i.test(text) && !text.includes("secret words"));
	assert.deepEqual((out as { items: unknown[] }).items, [
		{
			title: "Dinner with someone",
			from: "19:00",
			to: "21:00",
			expected: "6000",
		},
	]);
	let asked = false;
	const off = await read("day_plan", {
		plan: async () => {
			asked = true;
			return plan;
		},
	})({ date: "2026-12-08" }, ctxOf({ calendar: false }));
	assert.ok("off" in off && !asked);
});

test("trips lists masked summaries, and one trip in full by name", async () => {
	const list = (await read("trips")({})) as {
		count: number;
		trips: { title: string; forecast: number }[];
	};
	assert.equal(list.count, 1);
	assert.equal(list.trips[0]?.title, "Skiing with someone");
	const one = (await read("trips")({ trip: "skiing" })) as {
		lines: unknown[];
		bucketWouldNeedPerDay: number;
	};
	assert.equal(one.bucketWouldNeedPerDay, 1300);
	assert.deepEqual(one.lines, [
		{ line: "stay", label: "Stay", amount: 32000, how: "2 nights × 16 000 Ft" },
	]);
	assert.ok(!/anna/i.test(JSON.stringify([list, one])));
});

test("calendar_add makes a card, an hour long without an end", async () => {
	const out = await write("calendar_add")({
		title: "Gym",
		date: "2026-12-07",
		start: "7:00",
	});
	assert.deepEqual(out, {
		card: {
			body: "Add this to your calendar?",
			title: "Gym · Monday 7 December, 07:00 – 08:00",
			detail: null,
			confirm: "Add it",
			action: {
				type: "event_add",
				date: "2026-12-07",
				title: "Gym",
				startMin: 420,
				endMin: 480,
			},
		},
	});
	assert.ok(
		"ask" in
			(await write("calendar_add")({ title: "Gym", date: "2026-12-01" })),
	);
	const allDay = (await write("calendar_add")({
		title: "Mum's birthday",
		date: "2026-12-10",
	})) as { card: { title: string; action: { startMin: null } } };
	assert.equal(
		allDay.card.title,
		"Mum's birthday · Thursday 10 December, all day",
	);
	assert.equal(allDay.card.action.startMin, null);
});

test("step_done marks the latest step the user said they'd try", async () => {
	assert.deepEqual(await write("step_done")({ done: true }), { ask: NO_STEP });
	const out = (await write("step_done", {
		steps: (async () => [
			step({ id: T1, answer: "not_for_me" }),
			step(),
		]) as unknown as MoreDeps["steps"],
	})({ done: true })) as { card: { action: unknown; confirm: string } };
	assert.deepEqual(out.card.action, { type: "step_said", id: S1, said: "yes" });
	assert.equal(out.card.confirm, "I did it");
});

test("balance_set takes only an amount the user said", async () => {
	assert.ok("ask" in (await write("balance_set")({ amount: 184200 })));
	const out = (await write("balance_set")(
		{ amount: "184 200" },
		ctxOf({ question: "I have 184 200 Ft right now" }),
	)) as { card: { title: string; action: unknown } };
	assert.equal(out.card.title, "Balance: 184 200 Ft");
	assert.deepEqual(out.card.action, {
		type: "balance_set",
		amount: 184200,
		currency: "HUF",
	});
});

test("plan_trip makes a card, and refuses bad dates or a trip already planned", async () => {
	const out = (await write("plan_trip", { trips: async () => [] })({
		title: "Skiing",
		from: "2027-02-14",
		to: "2027-02-16",
	})) as { card: { title: string; action: unknown } };
	assert.equal(out.card.title, "Skiing · 14 Feb – 16 Feb");
	assert.deepEqual(out.card.action, {
		type: "trip_add",
		title: "Skiing",
		from: "2027-02-14",
		to: "2027-02-16",
	});
	assert.ok(
		"ask" in
			(await write("plan_trip")({
				title: "Skiing",
				from: "2027-02-14",
				to: "2027-04-16",
			})),
	);
	assert.ok(
		"ask" in
			(await write("plan_trip")({
				title: "Skiing with Anna",
				from: "2027-02-14",
				to: "2027-02-16",
			})),
	);
});

test("start_bucket offers the bucket under the masked title", async () => {
	const out = (await write("start_bucket")({ trip: "skiing" })) as {
		card: { title: string; action: unknown };
	};
	assert.equal(
		out.card.title,
		"Skiing with someone: put aside 1 300 Ft a day until 14 Feb",
	);
	assert.deepEqual(out.card.action, {
		type: "trip_bucket",
		tripId: T1,
		on: true,
	});
	assert.deepEqual(await write("start_bucket")({ trip: "Rome" }), {
		ask: WHICH_TRIP,
	});
});

test("change_trip_line needs the user's own amount", async () => {
	assert.deepEqual(
		await write("change_trip_line")({
			trip: "skiing",
			line: "stay",
			amount: 30000,
		}),
		{ ask: HOW_MUCH },
	);
	const out = (await write("change_trip_line")(
		{ trip: "skiing", line: "stay", amount: 30000 },
		ctxOf({ question: "make the stay 30 000" }),
	)) as { card: { title: string; detail: string; action: unknown } };
	assert.equal(out.card.title, "Skiing with someone: Stay 30 000 Ft");
	assert.equal(out.card.detail, "was 32 000 Ft");
	assert.deepEqual(out.card.action, {
		type: "trip_line",
		tripId: T1,
		line: "stay",
		amount: 30000,
	});
});

test("trip_purchase points at a purchase by its ref", async () => {
	const out = (await write("trip_purchase")({
		trip: "skiing",
		purchase: "p1",
		answer: "out",
	})) as { card: { action: unknown; detail: string } };
	assert.equal(out.card.detail, "Skiing with someone");
	assert.deepEqual(out.card.action, {
		type: "trip_match",
		tripId: T1,
		transactionId: P1,
		answer: "out",
	});
	assert.ok(
		"ask" in
			(await write("trip_purchase")({
				trip: "skiing",
				purchase: "r9",
				answer: "in",
			})),
	);
});
