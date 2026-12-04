import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createGoalSchema } from "@moosa/shared";
import { draftGoals, FOLLOW_UP } from "../src/lib/goal-draft";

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
		assert.equal(goal.originalWords, text);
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
	const [save] = await goalsFor("Spórolni akarok 200 ezer forintot");
	assert.ok(save?.type === "save_toward");
	assert.equal(save.target.amount, "200000");
	assert.equal(save.by, "2027-06-05");
});

test("vague or off-topic input gets a follow-up, not goals", async () => {
	for (const text of ["I want to be better", "What's the weather like?"])
		assert.deepEqual(await draftGoals(text, TODAY), { followUp: FOLLOW_UP });
});

test("model output is cleaned: words restored, unusable goals dropped", async () => {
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
				by: "2026-06-30",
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
		[["swap", "my words"]],
	);
});
