import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createGoalSchema } from "@moosa/shared";
import {
	ahead,
	checked,
	draftGoals,
	FOLLOW_UP,
	ruleDraft,
	SAVE_HOW_MUCH,
	STILL_THERE,
	saveTitle,
	weekly,
} from "../src/lib/goal-draft";

const realFetch = globalThis.fetch;
const TODAY = "2026-12-05";

beforeEach(() => {
	delete process.env.MISTRAL_API_KEY;
	mock.method(console, "warn", () => {});
});

afterEach(() => {
	globalThis.fetch = realFetch;
	delete process.env.MISTRAL_API_KEY;
	mock.restoreAll();
});

const goalsFor = async (text: string) => {
	const result = await draftGoals(text, TODAY);
	assert.ok("goals" in result, `expected goals for: ${text}`);
	for (const goal of result.goals) {
		createGoalSchema.parse(goal);
		// A saving goal gets a short title of its own (see saveTitle).
		if (goal.type !== "save_toward") assert.equal(goal.originalWords, text);
	}
	return result.goals;
};

test("junk food on gym days gives a swap and a limit", async () => {
	const goals = await goalsFor(
		"I waste money on junk food and I want to eat better on gym days",
	);
	assert.deepEqual(
		goals.map((g) => g.type),
		["swap", "limit"],
	);
});

test("the demo sentence gives a 10,000 Ft weekly delivery limit", async () => {
	const [goal] = await goalsFor(
		"I waste money on delivery and I want to spend less on it",
	);
	assert.ok(goal?.type === "limit");
	assert.equal(goal.subject, "delivery");
	assert.deepEqual(goal.cap, { amount: "10000", currency: "HUF" });
	assert.equal(goal.period, "week");
});

test("Hungarian input works", async () => {
	const [limit] = await goalsFor("Kevesebbet akarok költeni rendelésre");
	assert.ok(limit?.type === "limit" && limit.subject === "delivery");
	const [save] = await goalsFor("Spórolni akarok 200 ezer forintot nyárig");
	assert.ok(save?.type === "save_toward");
	assert.equal(save.target.amount, "200000");
	assert.equal(save.by, "2027-06-05");
	assert.equal(save.originalWords, "Save money");
});

test("vague or off-topic input gets a follow-up, not goals", async () => {
	for (const text of ["I want to be better", "What's the weather like?"])
		assert.deepEqual(await draftGoals(text, TODAY), { followUp: FOLLOW_UP });
});

test("saving without an amount asks how much, then drafts once it has one", async () => {
	// The goal step sends the picked chip and the words together (#84).
	for (const text of [
		"Save for something. save for a trip",
		"Spórolni szeretnék egy utazásra",
	])
		assert.deepEqual(await draftGoals(text, TODAY), {
			followUp: SAVE_HOW_MUCH,
		});
	const [save] = await goalsFor(
		"Save for something. save for a trip, 300 000 by summer",
	);
	assert.ok(save?.type === "save_toward");
	assert.equal(save.target.amount, "300000");
	assert.equal(save.originalWords, "Save for a trip");
	// A saving word with a topic is still a limit on that topic.
	const [limit] = await goalsFor("save money on delivery");
	assert.ok(limit?.type === "limit" && limit.subject === "delivery");
});

test("model output is cleaned: unusable goals dropped, titles kept", async () => {
	process.env.MISTRAL_API_KEY = "test-key";
	const content = JSON.stringify({
		goals: [
			{
				type: "limit",
				originalWords: "rewritten",
				subject: "coffee",
				cap: { amount: "0", currency: "HUF" },
				period: "week",
			},
			{
				type: "save_toward",
				originalWords: "rewritten",
				target: { amount: "100000", currency: "HUF" },
				by: "2025-06-30",
			},
			{
				type: "swap",
				originalWords: "rewritten",
				situation: "gym day",
				avoid: "fast_food",
				prefer: "groceries",
			},
		],
		followUp: null,
	});
	globalThis.fetch = (async () =>
		new Response(
			JSON.stringify({ choices: [{ message: { content } }] }),
		)) as typeof fetch;
	const result = await draftGoals("my words", TODAY);
	assert.ok("goals" in result);
	assert.deepEqual(
		result.goals.map((g) => [g.type, g.originalWords]),
		[["swap", "rewritten"]],
	);
});

const user = (text: string) => ({ from: "user" as const, text });
const moosa = (text: string) => ({ from: "moosa" as const, text });

test("model off: a follow-up with an amount refines the goal before it", async () => {
	const result = await draftGoals("make it 8000", TODAY, [
		user("less delivery"),
		moosa("[]"),
	]);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.ok(goal?.type === "limit");
	assert.equal(goal.subject, "delivery");
	assert.deepEqual(goal.cap, { amount: "8000", currency: "HUF" });
	assert.equal(goal.originalWords, "less delivery");
});

test("model off: the new amount wins over the earlier one", async () => {
	const result = await draftGoals("make it 300k", TODAY, [
		user("save 200k by summer"),
	]);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.ok(goal?.type === "save_toward");
	assert.equal(goal.target.amount, "300000");
	assert.equal(goal.originalWords, "Save money");
});

test("model off: a saving goal is titled from its purpose, not the whole prompt", async () => {
	const result = await draftGoals(
		"Save for something. for a trip, 300000 by summer",
		TODAY,
	);
	assert.ok("goals" in result);
	assert.deepEqual(
		result.goals.map((g) => [g.type, g.originalWords]),
		[["save_toward", "Save for a trip"]],
	);
	// The purpose can come from the message before the amount.
	const joined = await draftGoals("300000 by summer", TODAY, [
		user("save for a new laptop"),
	]);
	assert.ok("goals" in joined);
	assert.equal(joined.goals[0]?.originalWords, "Save for a new laptop");
});

test("a saving title keeps the purpose short and skips filler", () => {
	const cases: [string, string][] = [
		["Save for something. for a trip, 300000 by summer", "Save for a trip"],
		["save 300000 for a new laptop by june", "Save for a new laptop"],
		["save for my kids' education 500000", "Save for my kids' education"],
		["save for a trip to Rome in March, 200k", "Save for a trip"],
		["Save for a rainy day, 100 000", "Save for a rainy day"],
		["I want to save 200k", "Save money"],
		["save 100000 for six months", "Save money"],
		["save 300k for the next 3 months", "Save money"],
		["Spórolni akarok 200 ezer forintot", "Save money"],
		[
			"save 1 000 000 for a really very long winding purpose here",
			"Save money",
		],
	];
	for (const [text, title] of cases) assert.equal(saveTitle(text), title, text);
});

test("model off: a follow-up without an amount or a period is not joined", async () => {
	assert.deepEqual(await draftGoals("thanks", TODAY, [user("less delivery")]), {
		followUp: FOLLOW_UP,
	});
});

test("model off: only the nearest earlier user message is joined", async () => {
	const result = await draftGoals("monthly instead", TODAY, [
		user("less coffee"),
		moosa("[]"),
		user("less delivery"),
	]);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.ok(goal?.type === "limit");
	assert.equal(goal.subject, "delivery");
	assert.equal(goal.period, "month");
	assert.equal(goal.originalWords, "less delivery");
});

test("model off: a message that drafts on its own keeps its own words", async () => {
	const result = await draftGoals("less coffee", TODAY, [
		user("less delivery"),
	]);
	assert.ok("goals" in result);
	assert.deepEqual(
		result.goals.map((g) => [g.type, g.originalWords]),
		[["limit", "less coffee"]],
	);
});

type Body = {
	messages: { content: string }[];
	response_format: {
		json_schema: { schema: { properties: Record<string, unknown> } };
	};
};

const modelReplies = (...replies: unknown[]) => {
	process.env.MISTRAL_API_KEY = "test-key";
	const bodies: Body[] = [];
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		bodies.push(JSON.parse(init?.body as string));
		const reply = replies[Math.min(bodies.length, replies.length) - 1];
		return new Response(
			JSON.stringify({
				choices: [{ message: { content: JSON.stringify(reply) } }],
			}),
		);
	}) as typeof fetch;
	return bodies;
};

const delivery = (amount: string) => ({
	type: "limit",
	originalWords: "rewritten",
	subject: "delivery",
	cap: { amount, currency: "HUF" },
	period: "week",
});
const swap = {
	type: "swap",
	originalWords: "rewritten",
	situation: "gym day",
	avoid: "fast_food",
	prefer: "groceries",
};
const before = [user("less delivery"), moosa("[]")];

test("the model's title is the goal's words, and earlier turns go as they are", async () => {
	const bodies = modelReplies({ goals: [delivery("8000")], followUp: null });
	const result = await draftGoals("make it 8000", TODAY, before);
	assert.ok("goals" in result);
	assert.equal(result.goals[0]?.originalWords, "rewritten");
	assert.deepEqual(JSON.parse(bodies[0]?.messages[1]?.content ?? ""), {
		text: "make it 8000",
		today: TODAY,
		currency: "HUF",
		earlier: before,
	});
});

const GYM_TEXT =
	"I waste money on junk food and I want to eat better on gym days";

test("a gym-day swap in free words gets category words and its limit", async () => {
	modelReplies({
		goals: [
			{
				type: "swap",
				originalWords: "Better food on gym days",
				situation: "on gym days",
				avoid: "junk food",
				prefer: "better food",
			},
		],
		followUp: null,
	});
	const result = await draftGoals(GYM_TEXT, TODAY);
	assert.ok("goals" in result);
	assert.deepEqual(result.goals, [
		{
			type: "swap",
			originalWords: "Better food on gym days",
			situation: "gym day",
			avoid: "fast_food",
			prefer: "groceries",
		},
		{
			type: "limit",
			originalWords: "Less fast food",
			subject: "fast_food",
			cap: { amount: "8000", currency: "HUF" },
			period: "week",
		},
	]);
});

test("a complete gym-day reply is left alone", async () => {
	const limit = {
		type: "limit",
		originalWords: "x",
		subject: "fast_food",
		cap: { amount: "6000", currency: "HUF" },
		period: "week",
	};
	modelReplies({ goals: [swap, limit], followUp: null });
	const result = await draftGoals(GYM_TEXT, TODAY);
	assert.ok("goals" in result);
	assert.equal(result.goals.length, 2);
	const [first, second] = result.goals;
	assert.deepEqual(first, swap);
	assert.ok(second?.type === "limit");
	assert.equal(second.cap.amount, "6000");
});

test("a gym-day limit in free words gets the category, keeping its cap", async () => {
	modelReplies({
		goals: [
			swap,
			{
				type: "limit",
				originalWords: "Less junk food",
				subject: "junk food",
				cap: { amount: "6000", currency: "HUF" },
				period: "week",
			},
		],
		followUp: null,
	});
	const result = await draftGoals(GYM_TEXT, TODAY);
	assert.ok("goals" in result);
	const [, limit] = result.goals;
	assert.ok(limit?.type === "limit");
	assert.equal(limit.subject, "fast_food");
	assert.deepEqual(limit.cap, { amount: "6000", currency: "HUF" });
	assert.equal(limit.period, "week");
});

test("a gym-day reply with three goals gets no limit added", async () => {
	const saving = {
		type: "save_toward",
		originalWords: "x",
		target: { amount: "100000", currency: "HUF" },
		by: "2027-06-05",
	};
	const otherSwap = {
		type: "swap",
		originalWords: "x",
		situation: "on weekends",
		avoid: "coffee shop coffee",
		prefer: "home coffee",
	};
	const goals = [swap, otherSwap, saving];
	modelReplies({ goals, followUp: null });
	const result = await draftGoals(GYM_TEXT, TODAY);
	assert.ok("goals" in result);
	assert.deepEqual(result.goals, goals);
});

test("free words are left alone without a gym day", async () => {
	modelReplies({
		goals: [
			{
				type: "swap",
				originalWords: "x",
				situation: "in the morning",
				avoid: "coffee shop coffee",
				prefer: "home coffee",
			},
		],
		followUp: null,
	});
	const result = await draftGoals("I spend too much on coffee", TODAY);
	assert.ok("goals" in result);
	assert.equal(result.goals.length, 1);
	const [goal] = result.goals;
	assert.ok(goal?.type === "swap");
	assert.deepEqual(
		[goal.situation, goal.avoid, goal.prefer],
		["in the morning", "coffee shop coffee", "home coffee"],
	);
});

test("model on but invalid output: the history fallback drafts instead", async () => {
	const bodies = modelReplies({ nonsense: true });
	const result = await draftGoals("make it 8000", TODAY, before);
	assert.equal(bodies.length > 0, true);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.ok(goal?.type === "limit");
	assert.deepEqual(goal.cap, { amount: "8000", currency: "HUF" });
	assert.equal(goal.originalWords, "less delivery");
});

test("without history the request is what it was", async () => {
	const bodies = modelReplies({ goals: [swap], followUp: null });
	await draftGoals("my words", TODAY);
	const body = bodies[0];
	assert.equal(
		body?.messages[1]?.content,
		JSON.stringify({ text: "my words", today: TODAY, currency: "HUF" }),
	);
	assert.equal(
		"about" in (body?.response_format.json_schema.schema.properties ?? {}),
		false,
	);
	assert.equal(body?.messages[0]?.content.includes("earlier"), false);
});

test("a monthly or yearly figure is broken down to a week", () => {
	const limit = (amount: string, period: "month" | "year", text: string) =>
		weekly(
			{
				type: "limit",
				originalWords: "x",
				subject: "other",
				cap: { amount, currency: "HUF" },
				period,
			},
			text,
		);
	assert.deepEqual(
		[
			limit("300000", "month", "budget 300k a month"),
			limit("3600000", "year", "3.6 million a year"),
			limit("12000", "month", "actually lets make that 12000"),
			limit("8000", "month", "monthly instead"),
			limit("12000", "month", "I'm having a hard month, make it 12000"),
			limit("40000", "month", "40000 per month"),
			limit("40000", "month", "havi 40000"),
			limit("40000", "month", "40000/month"),
		].map((g) => g.type === "limit" && [g.cap.amount, g.period]),
		[
			["69200", "week"],
			["69200", "week"],
			["12000", "month"],
			["8000", "month"],
			["12000", "month"],
			["9200", "week"],
			["9200", "week"],
			["9200", "week"],
		],
	);
});

test("a period word counts only when it is tied to the amount", async () => {
	const cases: [string, unknown, [string, string]][] = [
		[
			"I'm having a hard month, make it 12000",
			{ ...delivery("12000"), period: "month" },
			["12000", "week"],
		],
		["make it 12000 to fix my behaviour", delivery("12000"), ["12000", "week"]],
		["legyen 8000 evésre", delivery("8000"), ["8000", "week"]],
		["make it 6000, I order on gym days", delivery("6000"), ["6000", "week"]],
		["heti 9000", delivery("15000"), ["9000", "week"]],
		["havi 40000 legyen", delivery("15000"), ["9200", "week"]],
		["make it 600000 a year", delivery("15000"), ["11500", "week"]],
	];
	for (const [text, goal, expected] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(text, TODAY, drafted);
		assert.ok("goals" in result, text);
		const [limit] = result.goals;
		assert.deepEqual(
			limit?.type === "limit" && [limit.cap.amount, limit.period],
			expected,
			text,
		);
	}
});

const drafted = [
	user("I spend too much on food delivery"),
	moosa(
		JSON.stringify([
			{
				type: "limit",
				subject: "delivery",
				cap: { amount: "15000", currency: "HUF" },
				period: "week",
			},
		]),
	),
];

const saved = [
	user("save 100k by summer"),
	moosa(
		JSON.stringify([
			{
				type: "save_toward",
				target: { amount: "100000", currency: "HUF" },
				by: "2027-06-21",
			},
		]),
	),
];

test("a goal already on a card is not sent again", async () => {
	modelReplies({ goals: [delivery("15000")], followUp: null });
	assert.deepEqual(await draftGoals("thanks", TODAY, drafted), {
		followUp: STILL_THERE,
	});
	modelReplies({
		goals: [delivery("15000")],
		followUp: "You're welcome!",
	});
	assert.deepEqual(await draftGoals("thanks", TODAY, drafted), {
		followUp: "You're welcome!",
	});
});

test("an answer to a question comes with the changed card", async () => {
	modelReplies({
		goals: [delivery("10000")],
		followUp: "Yes, 10 000 Ft leaves more room each week.",
	});
	const result = await draftGoals(
		"what if i made it 10000, would that be better for my budget?",
		TODAY,
		drafted,
	);
	assert.ok("goals" in result);
	assert.equal(result.body, "Yes, 10 000 Ft leaves more room each week.");
	assert.equal(
		result.goals[0]?.type === "limit" && result.goals[0].cap.amount,
		"10000",
	);
});

test("an unusable goal asks for the missing piece", async () => {
	modelReplies({
		goals: [
			{
				type: "save_toward",
				originalWords: "x",
				target: { amount: "15000", currency: "HUF" },
				by: TODAY,
			},
		],
		followUp: null,
	});
	assert.deepEqual(
		await draftGoals(
			"actually id like to save it on car maintenance",
			TODAY,
			drafted,
		),
		{ followUp: "By when would you like to have 15 000 Ft saved?" },
	);
	modelReplies({
		goals: [
			{
				type: "save_toward",
				originalWords: "x",
				target: { amount: "10000", currency: "HUF" },
				by: TODAY,
			},
		],
		followUp: null,
	});
	assert.deepEqual(await draftGoals("I want to save money", TODAY), {
		followUp: "How much would you like to save, and by when?",
	});
	modelReplies({
		goals: [{ ...delivery("0"), subject: "fast_food" }],
		followUp: null,
	});
	assert.deepEqual(await draftGoals("less burgers", TODAY), {
		followUp: "How much a week would you like to spend on fast food?",
	});
});

test("a saving date already past is moved to next year", () => {
	const save = (by: string) =>
		ahead(
			{
				type: "save_toward",
				originalWords: "x",
				target: { amount: "15000", currency: "HUF" },
				by,
			},
			TODAY,
		);
	assert.deepEqual(
		["2026-06-21", TODAY, "2025-01-01", "2027-03-01"].map(
			(by) => save(by).type === "save_toward" && save(by).by,
		),
		["2027-06-21", TODAY, "2025-01-01", "2027-03-01"],
	);
});

test("a tweak to the last card is applied in code, keeping its period", async () => {
	const cases: [string, unknown, [string, string]][] = [
		["actually lets make that 12000", delivery("15000"), ["12000", "week"]],
		[
			"make it 8000",
			{ ...delivery("8000"), period: "month" },
			["8000", "week"],
		],
		["make it 40000 a month", delivery("15000"), ["9200", "week"]],
		["make it 3000 a day", delivery("15000"), ["3000", "day"]],
	];
	for (const [text, goal, expected] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(text, TODAY, drafted);
		assert.ok("goals" in result, text);
		const [limit] = result.goals;
		assert.deepEqual(
			limit?.type === "limit" && [limit.cap.amount, limit.period],
			expected,
			text,
		);
	}
});

test("a tweak leaves other goals and a changed period alone", async () => {
	modelReplies({
		goals: [{ ...delivery("5000"), subject: "coffee" }, swap],
		followUp: null,
	});
	const other = await draftGoals(
		"coffee 5000 a week and gym swap",
		TODAY,
		drafted,
	);
	assert.ok("goals" in other);
	assert.deepEqual(
		other.goals.map((g) => g.type === "limit" && g.cap.amount),
		["5000", false],
	);
	modelReplies({
		goals: [{ ...delivery("65000"), period: "month" }],
		followUp: null,
	});
	const monthly = await draftGoals("monthly instead", TODAY, drafted);
	assert.ok("goals" in monthly);
	const [limit] = monthly.goals;
	assert.deepEqual(
		limit?.type === "limit" && [limit.cap.amount, limit.period],
		["65000", "month"],
	);
});

test("a saving tweak changes the target and keeps the model's date", async () => {
	modelReplies({
		goals: [
			{
				type: "save_toward",
				originalWords: "x",
				target: { amount: "100000", currency: "HUF" },
				by: "2027-06-21",
			},
		],
		followUp: null,
	});
	const result = await draftGoals("make it 150k", TODAY, saved);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.deepEqual(
		goal?.type === "save_toward" && [goal.target.amount, goal.by],
		["150000", "2027-06-21"],
	);
});

test("a tweak takes the amount only when the message has exactly one", async () => {
	const shopping = {
		...delivery("20000"),
		subject: "shopping",
		period: "month",
	};
	const cases: [string, unknown[], [string, string][]][] = [
		["lower it from 15000 to 12000", [delivery("12000")], [["12000", "week"]]],
		["in 2 weeks make it 12000", [delivery("15000")], [["12000", "week"]]],
		["make it 12k", [delivery("15000")], [["12000", "week"]]],
		["make it 12 000", [delivery("15000")], [["12000", "week"]]],
		["cut it by 20%", [delivery("12000")], [["12000", "week"]]],
		[
			"add 20000 a month for shopping and make delivery 8000",
			[shopping, delivery("8000")],
			[
				["4600", "week"],
				["8000", "week"],
			],
		],
	];
	for (const [text, goals, expected] of cases) {
		modelReplies({ goals, followUp: null });
		const result = await draftGoals(text, TODAY, drafted);
		assert.ok("goals" in result, text);
		assert.deepEqual(
			result.goals.map((g) => g.type === "limit" && [g.cap.amount, g.period]),
			expected,
			text,
		);
	}
});

test("a year in a saving tweak is not an amount", async () => {
	const save = (amount: string, by: string) => ({
		type: "save_toward",
		originalWords: "x",
		target: { amount, currency: "HUF" },
		by,
	});
	const cases: [string, unknown, [string, string]][] = [
		[
			"make it by 2028 instead",
			save("100000", "2028-06-21"),
			["100000", "2028-06-21"],
		],
		[
			"make it 150k by 2028",
			save("100000", "2028-06-21"),
			["150000", "2028-06-21"],
		],
	];
	for (const [text, goal, expected] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(text, TODAY, saved);
		assert.ok("goals" in result, text);
		const [first] = result.goals;
		assert.deepEqual(
			first?.type === "save_toward" && [first.target.amount, first.by],
			expected,
			text,
		);
	}
});

test("#197: with no AI, a date alone completes the saving goal asked about", async () => {
	const result = await draftGoals("by the end of June", "2026-12-05", [
		{ from: "user", text: "I want to save 100k for a trip" },
		{ from: "moosa", text: "By when would you like to save 100 000 Ft?" },
	]);
	assert.ok("goals" in result);
	const [goal] = result.goals;
	assert.equal(goal?.type, "save_toward");
	assert.equal(goal?.type === "save_toward" && goal.target.amount, "100000");
});

const fund = (
	every: "week" | "month" | null,
	originalWords: string,
	by = "2026-12-12",
) => ({
	type: "save_toward",
	originalWords,
	target: { amount: "15000", currency: "HUF" },
	by,
	every,
});
const kept = (
	originalWords: string,
	by: string,
	amount = "15000",
	every?: "week" | "month",
) => [
	{
		type: "save_toward",
		originalWords,
		target: { amount, currency: "HUF" },
		by,
		...(every ? { every } : {}),
	},
];

const carUntilJune = {
	type: "save_toward",
	originalWords: "Car fund",
	target: { amount: "15000", currency: "HUF" },
	by: "2026-12-12",
	every: "week",
	until: "2027-06-30",
};

test("#133: a regular saving amount keeps its purpose and rhythm on the card", async () => {
	const cases: [unknown, unknown, boolean?][] = [
		[
			fund("week", "Car maintenance fund"),
			kept("Car maintenance fund", "2026-12-12", "15000", "week"),
		],
		[
			fund("month", "New laptop", "2026-12-31"),
			kept("New laptop", "2026-12-12", "15000", "week"),
		],
		[
			fund("week", "Weekly car fund", TODAY),
			kept("Weekly car fund", "2026-12-12", "15000", "week"),
		],
		[fund("week", "Car fund", "2027-06-30"), [carUntilJune], true],
		[fund("week", "Car fund", "2026-06-30"), [carUntilJune], true],
		[
			fund(null, "Summer trip", "2027-03-01"),
			[
				{
					...carUntilJune,
					originalWords: "Summer trip",
					until: "2027-03-01",
				},
			],
			true,
		],
	];
	for (const [goal, expected, dated] of cases) {
		modelReplies({ goals: [goal], followUp: null });
		const result = await draftGoals(
			`15000 a week for car maintenance${dated ? " until June" : ""}`,
			TODAY,
		);
		assert.ok("goals" in result);
		assert.deepEqual(result.goals, expected);
	}
});

test("#133: a regular saving goal is not sent again, and a tweak keeps its rhythm", async () => {
	const earlier = [
		user("15000 a week for car maintenance"),
		moosa(
			JSON.stringify([
				{
					type: "save_toward",
					target: { amount: "15000", currency: "HUF" },
					by: "2026-12-12",
					every: "week",
				},
			]),
		),
	];
	modelReplies({ goals: [fund("week", "Car fund")], followUp: null });
	assert.deepEqual(await draftGoals("thanks", TODAY, earlier), {
		followUp: STILL_THERE,
	});
	modelReplies({ goals: [fund("week", "Car fund")], followUp: null });
	const result = await draftGoals("make it 20000", TODAY, earlier);
	assert.ok("goals" in result);
	assert.deepEqual(
		result.goals,
		kept("Car fund", "2026-12-12", "20000", "week"),
	);
});

test("#229: a tweak keeps a regular saving goal's end date", async () => {
	const earlier = [
		user("15000 a week for car maintenance until June"),
		moosa(
			JSON.stringify([
				{
					type: "save_toward",
					target: { amount: "15000", currency: "HUF" },
					by: "2026-12-12",
					every: "week",
					until: "2027-06-30",
				},
			]),
		),
	];
	modelReplies({ goals: [fund("week", "Car fund")], followUp: null });
	assert.deepEqual(await draftGoals("thanks", TODAY, earlier), {
		followUp: STILL_THERE,
	});
	modelReplies({ goals: [fund("week", "Car fund")], followUp: null });
	const result = await draftGoals("make it 20000", TODAY, earlier);
	assert.ok("goals" in result);
	assert.deepEqual(result.goals, [
		{ ...carUntilJune, target: { amount: "20000", currency: "HUF" } },
	]);
	modelReplies({
		goals: [
			{
				...fund("week", "New bike"),
				target: { amount: "12000", currency: "HUF" },
			},
		],
		followUp: null,
	});
	const bike = await draftGoals("also 12000 a week for a bike", TODAY, earlier);
	assert.ok("goals" in bike);
	assert.deepEqual(bike.goals, kept("New bike", "2026-12-12", "12000", "week"));
});

test("#133: model off, a weekly saving amount keeps its purpose and rhythm", async () => {
	assert.deepEqual(
		await goalsFor("save 15000 a week for car maintenance"),
		kept("Save for car maintenance", "2026-12-12", "15000", "week"),
	);
	assert.deepEqual(
		await goalsFor("save 300000 for a trip by summer"),
		kept("Save for a trip", "2027-06-05", "300000"),
	);
});

test("#226: saving goals keep the user's rhythm and date, and titles carry no amounts", () => {
	const save = {
		type: "save_toward" as const,
		originalWords: "Save 15 000 Ft",
		target: { amount: "15000", currency: "HUF" },
		by: "2027-01-06",
		every: "month" as const,
	};
	assert.deepEqual(
		checked(save, "heti 10 ezret félretennék nyaralásra", "2026-12-06"),
		{
			...save,
			originalWords: "Save money",
			every: "week",
			by: "2026-12-13",
		},
	);
	const once = { ...save, every: null, originalWords: "Car savings" };
	assert.equal(checked(once, "save 200000", "2026-12-06").by, "2026-12-06");
	assert.equal(
		checked(once, "save 500000 for a car by December", "2026-12-06").by,
		"2027-01-06",
	);
	assert.equal(
		checked(once, "300 ezret nyárig", "2026-12-06").by,
		"2027-01-06",
	);
	const [hu] = ruleDraft("heti 10 ezret félretennék", "2026-12-06").goals;
	assert.equal(hu?.type === "save_toward" && hu.target.amount, "10000");
});

test("#229: no invented purpose, and next December said in December is next year", () => {
	const save = {
		type: "save_toward" as const,
		originalWords: "Save toward repair",
		target: { amount: "15000", currency: "HUF" },
		by: "2026-12-31",
		every: null,
	};
	const title = (said: string) =>
		checked(save, said, "2026-12-06").originalWords;
	assert.equal(title("save 15000 a week"), "Save money");
	assert.equal(title("spórolni szeretnék 300 ezret nyárig"), "Save money");
	assert.equal(title("car repair, 15000 a week"), "Save toward repair");
	assert.equal(
		title("heti 10 ezret félretennék nyaralásra"),
		"Save toward repair",
	);
	const by = (said: string) => checked(save, said, "2026-12-06").by;
	assert.equal(by("save 300000 by next December"), "2027-12-31");
	assert.equal(by("save 300000 by December"), "2026-12-31");
	assert.equal(by("300 ezret jövő decemberig"), "2027-12-31");
});
