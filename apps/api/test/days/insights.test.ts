import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type DayComparison,
	dayInsightsResponseSchema,
	type Goal,
	type Pattern,
} from "@moosa/shared";
import type { Added } from "../../src/lib/days/added";
import {
	dayInsights,
	type InsightInput,
	type InsightsDeps,
	insightFacts,
	modelInput,
} from "../../src/lib/days/insights";
import type { WritingStore } from "../../src/lib/days/writings";
import type { StructuredClient } from "../../src/lib/llm-seam";
import type { RawWindow } from "../../src/lib/review/load";

// Sunday 6 December 2026; tomorrow is Monday the 7th.
const TODAY = "2026-12-06";
const NOW = new Date("2026-12-06T10:00:00+01:00");
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);
const uuid = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const FOOD_GOAL: Goal = {
	id: uuid(90),
	type: "limit",
	originalWords: "Spend less on fast food",
	subject: "fast food",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const FIT_GOAL: Goal = {
	id: uuid(91),
	type: "swap",
	originalWords: "I want to get fit",
	situation: "after class",
	avoid: "delivery",
	prefer: "gym",
};

const comparison: DayComparison = {
	id: "busy_free:food",
	group: "food",
	sentence: "x",
	busy: {
		days: 8,
		perDay: { amount: "4200", currency: "HUF" },
		dates: ["2026-12-03", "2026-12-01"],
	},
	free: {
		days: 9,
		perDay: { amount: "2000", currency: "HUF" },
		dates: ["2026-12-05"],
	},
	ratio: 2.1,
	higher: "busy",
};

const tx = (
	n: number,
	merchant = "Burger King 0423 BUDAPEST",
	category = "fast_food",
) => ({
	id: uuid(n),
	money: { amount: "2500", currency: "HUF" },
	merchantRaw: merchant,
	merchantName: merchant,
	category,
	occurredAt: "2026-12-01T12:00:00.000Z",
	source: "bank" as const,
});

const pattern = (
	n: number,
	weekly: number,
	over: Partial<Pattern> = {},
): Pattern => ({
	id: uuid(n),
	situation: {
		kind: "long_weekday",
		weekday: "mon",
		timeOfDay: null,
		label: "long Mondays",
	},
	category: "fast_food",
	matched: 4,
	of: 5,
	typicalTime: "12:30",
	usualCost: { amount: "2500", currency: "HUF" },
	weeklyCost: { amount: String(weekly), currency: "HUF" },
	evidence: [{ date: "2026-11-30", transactions: [tx(n + 100)] }],
	sentence: "x",
	verdict: "none",
	coveredByGoalId: null,
	uses: ["calendar"],
	...over,
});

/** Monday the 7th: 6 hours booked. */
const RAW: RawWindow = {
	transactions: [],
	events: [
		{
			id: "e1",
			kind: "class",
			title: "Therapy with Dr Kovács",
			startsAt: at("2026-12-07", "08:00"),
			endsAt: at("2026-12-07", "14:00"),
		},
	],
	workouts: [],
	goals: [FOOD_GOAL, FIT_GOAL],
	reflections: [],
} as unknown as RawWindow;

const NO_ADDED: Added = { events: [], purchases: [], told: [] };
const ADDED: Added = {
	events: [
		{ title: "Gym", startsAt: at("2026-12-02", "07:00") },
		{ title: "gym ", startsAt: at("2026-12-04", "07:00") },
		{ title: "Gym", startsAt: at("2026-12-05", "07:00") },
	],
	purchases: [
		{
			what: "Shake Bar 1234",
			amount: 1500,
			currency: "HUF",
			occurredAt: at("2026-12-04", "08:00"),
			category: null,
		},
		{
			what: "Nagy Eszter",
			amount: 3000,
			currency: "HUF",
			occurredAt: at("2026-12-05", "08:00"),
			category: null,
		},
	],
	told: [],
};

const input = (over: Partial<InsightInput> = {}): InsightInput => ({
	today: TODAY,
	raw: RAW,
	comparisons: [comparison],
	patterns: [
		pattern(1, 6500),
		pattern(2, 9000, {
			situation: {
				kind: "gym_day",
				weekday: null,
				timeOfDay: null,
				label: "gym days",
			},
			uses: ["workouts"],
			category: "delivery",
		}),
		pattern(3, 500),
	],
	goals: [FOOD_GOAL, FIT_GOAL],
	added: ADDED,
	privacy: { aiUsesCalendar: true, aiUsesPurchaseDetails: true },
	names: ["Nagy Eszter"],
	...over,
});

test("ranked by money at stake, at most 3, each with a figure, goal and action", () => {
	const facts = insightFacts(input());
	assert.equal(facts.length, 3);
	// Weekly: delivery pattern 9 000, busy days (4200-2000)*8*7/42 ≈ 2 933 ... pattern 6 500.
	assert.deepEqual(
		facts.map((f) => f.id),
		[`pattern:${uuid(2)}`, `pattern:${uuid(1)}`, "added:purchases"],
	);
	const fastFood = facts[1];
	assert.equal(fastFood?.figure, "6 500 Ft");
	assert.equal(fastFood?.goal?.id, FOOD_GOAL.id);
	// Long Mondays, and Monday has 6 h booked: plan it.
	assert.deepEqual(fastFood?.action, {
		type: "plan",
		label: "Add to the plan",
		date: "2026-12-07",
		title: "Pack lunch",
		amount: { amount: "0", currency: "HUF" },
	});
	// Gym days are not ahead in the window: ask Moosa.
	assert.equal(facts[0]?.action.type, "ask");
});

test("busy days: 2.1× with a plan for the busy day ahead, else open tomorrow", () => {
	const only = insightFacts(input({ patterns: [], added: NO_ADDED }));
	assert.equal(only.length, 1);
	const busy = only[0];
	assert.equal(busy?.figure, "2.1×");
	assert.equal(busy?.goal?.id, FOOD_GOAL.id);
	assert.equal(busy?.action.type, "plan");
	assert.equal(busy?.action.type === "plan" && busy.action.date, "2026-12-07");
	assert.match(busy?.rule.detail ?? "", /Tomorrow has 6 h booked/);

	const quiet = insightFacts(
		input({ patterns: [], added: NO_ADDED, raw: { ...RAW, events: [] } }),
	);
	assert.deepEqual(quiet[0]?.action, {
		type: "open_day",
		label: "Plan tomorrow",
		date: "2026-12-07",
	});
});

test("added events: 3 gym sessions this week, linked to the fitness goal", () => {
	const facts = insightFacts(input({ patterns: [], comparisons: [] }));
	const gym = facts.find((f) => f.id.startsWith("added:gym"));
	assert.equal(gym?.figure, "3");
	assert.equal(gym?.goal?.id, FIT_GOAL.id);
	assert.match(gym?.rule.title ?? "", /You added “Gym” 3 times this week/);
	assert.ok(
		insightFacts(input({ comparisons: [], patterns: [], added: NO_ADDED }))
			.length === 0,
	);
});

test("privacy: no titles, merchants or names to the model when the switches are off", () => {
	const off = modelInput(
		insightFacts(
			input({
				privacy: { aiUsesCalendar: false, aiUsesPurchaseDetails: false },
			}),
		),
	);
	const sent = JSON.stringify(off);
	assert.ok(!/shake|burger|eszter|therapy|kov|"Gym"/i.test(sent), sent);
	// The comparison and the calendar-found pattern are not sent at all.
	assert.ok(!sent.includes("busy_free"));
	assert.ok(!sent.includes(uuid(1)));

	const on = JSON.stringify(
		modelInput(
			insightFacts(input({ comparisons: [], patterns: [pattern(1, 6500)] })),
		),
	);
	// Shop names with digit words dropped; a person's name never; event titles never.
	assert.match(on, /Burger King BUDAPEST/);
	assert.match(on, /Shake Bar/);
	assert.ok(!/eszter|therapy|1234|0423/i.test(on), on);
});

function memory(): WritingStore & { puts: number } {
	const rows = new Map<string, { factsHash: string; payload: unknown }>();
	return {
		puts: 0,
		async get(u, k) {
			return rows.get(`${u}|${k}`) ?? null;
		},
		async put(u, k, factsHash, payload) {
			this.puts++;
			rows.set(`${u}|${k}`, { factsHash, payload });
		},
	};
}

const deps = (over: Partial<InsightsDeps> = {}): Partial<InsightsDeps> => ({
	loadRaw: async () => RAW,
	patterns: async () => [pattern(1, 6500)],
	added: async () => NO_ADDED,
	privacy: async () => ({ aiUsesCalendar: true, aiUsesPurchaseDetails: true }),
	names: async () => [],
	compare: () => [comparison],
	writings: memory(),
	now: () => NOW,
	...over,
});

test("the model words the cards; kept per facts, asked once", async () => {
	let calls = 0;
	const client = (async (o: { input: { cards: { id: string }[] } }) => {
		calls++;
		return {
			cards: o.input.cards.map((c) => ({
				id: c.id,
				title: c.id.startsWith("busy")
					? "Busy days cost you 2.1× on eating out."
					: "Fast food keeps coming on long Mondays.",
				detail: c.id.startsWith("busy")
					? "Tomorrow has 6 h booked, you could pack lunch."
					: "You could pack lunch on Monday.",
				label: "Pack lunch",
				question: null,
			})),
		};
	}) as unknown as StructuredClient;
	const writings = memory();
	const d = deps({ writings, seam: { client, isLive: () => true } });
	const res = dayInsightsResponseSchema.parse(await dayInsights("u", d));
	assert.equal(res.insights.length, 2);
	assert.equal(
		res.insights[0]?.title,
		"Fast food keeps coming on long Mondays.",
	);
	assert.equal(res.insights[0]?.action.label, "Pack lunch");
	await dayInsights("u", d);
	assert.equal(calls, 1);
	assert.equal(writings.puts, 1);
});

test("a card breaking a rule, or no model: plain rule words", async () => {
	const client = (async (o: { input: { cards: { id: string }[] } }) => ({
		cards: o.input.cards.map((c) => ({
			id: c.id,
			title: "You failed again!",
			detail: "You spent 99 999 Ft.",
			label: "Fix it",
			question: null,
		})),
	})) as unknown as StructuredClient;
	const res = await dayInsights(
		"u",
		deps({ seam: { client, isLive: () => true } }),
	);
	assert.equal(res.insights[0]?.title, "Fast food on long Mondays.");
	const none = await dayInsights("u", deps({ seam: { isLive: () => false } }));
	assert.deepEqual(
		none.insights.map((i) => i.title),
		["Fast food on long Mondays.", "Busy days cost you 2.1× on eating out."],
	);
});

test("names not read: titles and merchants stay out", async () => {
	const seen: string[] = [];
	const client = (async (o: { input: unknown }) => {
		seen.push(JSON.stringify(o.input));
		return { cards: [] };
	}) as unknown as StructuredClient;
	await dayInsights(
		"u",
		deps({
			added: async () => ADDED,
			names: async () => {
				throw new Error("down");
			},
			seam: { client, isLive: () => true },
		}),
	);
	assert.equal(seen.length, 1);
	assert.ok(!/gym|shake|burger/i.test(seen[0] ?? ""), seen[0]);
});
