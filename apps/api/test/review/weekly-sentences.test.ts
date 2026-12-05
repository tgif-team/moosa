import assert from "node:assert/strict";
import { test } from "node:test";
import type { WeekGoal } from "@moosa/shared";
import type { StructuredClient } from "../../src/lib/llm-seam";
import type { WeekNumbers } from "../../src/lib/review/weekly";
import {
	composeWeekSentences,
	guardWeekSentences,
	makeWeekLlm,
	ruleSentences,
	type WeekLlm,
	type WeekLlmInput,
} from "../../src/lib/review/weekly-sentences";

const numbers = (overrides: Partial<WeekNumbers> = {}): WeekNumbers => ({
	start: "2026-11-30",
	end: "2026-12-06",
	through: "2026-12-06",
	complete: false,
	average: 52,
	scoredDays: 6,
	trend: null,
	bestDay: null,
	goals: [],
	...overrides,
});

const huf = (amount: string) => ({ amount, currency: "HUF" });

const deliveryOverBy3500: WeekGoal = {
	goalId: "00000000-0000-4000-9000-000000000001",
	label: "Delivery under 10 000 Ft",
	outcome: "slipped",
	kind: "limit_week",
	subject: "delivery",
	cap: huf("10000"),
	spent: huf("13500"),
	over: huf("3500"),
};
const deliveryHeld: WeekGoal = {
	...deliveryOverBy3500,
	spent: huf("7200"),
	over: huf("0"),
	outcome: "held",
};
const monday72 = {
	date: "2026-11-30",
	score: 72,
	tier: { key: "green" as const, label: "In rhythm" },
};

test("rules: an unfinished week with a slipped delivery limit", () => {
	assert.equal(
		ruleSentences(
			numbers({
				complete: false,
				average: 52,
				trend: { previousAverage: 55, delta: -3, direction: "down" },
				goals: [deliveryOverBy3500],
			}),
		),
		"Your week so far averaged 52, 3 points under your last three weeks. Food delivery went over by 3 500 Ft.",
	);
});

test("rules: a finished, level week where everything held", () => {
	assert.equal(
		ruleSentences(
			numbers({
				complete: true,
				average: 52,
				trend: { previousAverage: 53, delta: -1, direction: "level" },
				bestDay: monday72,
				goals: [deliveryHeld],
			}),
		),
		"Your week averaged 52, level with your last three weeks. Monday was your best day at 72.",
	);
});

test("rules: just out of learning, so no trend", () => {
	assert.equal(
		ruleSentences(
			numbers({ complete: true, average: 52, trend: null, bestDay: monday72 }),
		),
		"Your week averaged 52. Monday was your best day at 72.",
	);
});

test("rules: above, and level inside the band", () => {
	assert.match(
		ruleSentences(
			numbers({
				complete: true,
				average: 52,
				trend: { previousAverage: 49, delta: 3, direction: "up" },
			}),
		),
		/3 points above/,
	);
	assert.match(
		ruleSentences(
			numbers({
				complete: true,
				average: 52,
				trend: { previousAverage: 51, delta: 1, direction: "level" },
			}),
		),
		/level with/,
	);
});

test("rules: a learning week", () => {
	assert.equal(
		ruleSentences(numbers({ average: null })),
		"Moosa is still learning your week, so there is no score to sum up yet.",
	);
});

test("rules: another slipped goal, when no weekly limit went over", () => {
	const swap: WeekGoal = {
		goalId: "00000000-0000-4000-9000-000000000002",
		label: "Coffee at home",
		outcome: "slipped",
		kind: "swap",
		avoid: "cafe",
		prefer: "groceries",
		avoidCount: 4,
		preferCount: 1,
	};
	assert.equal(
		ruleSentences(
			numbers({ complete: false, goals: [swap], bestDay: monday72 }),
		),
		"Your week so far averaged 52. Coffee at home slipped so far, and you can adjust it if it no longer fits.",
	);
	assert.equal(
		ruleSentences(numbers({ complete: true, goals: [swap] })),
		"Your week averaged 52. Coffee at home slipped, and you can adjust it if it no longer fits.",
	);
});

test("rules: a slipped goal's raw words start the sentence capitalised, without their full stop", () => {
	const limit: WeekGoal = {
		goalId: "00000000-0000-4000-9000-000000000004",
		label: "order less delivery",
		outcome: "slipped",
		kind: "limit_month",
		subject: "delivery",
		cap: huf("40000"),
		spent: huf("30000"),
		evenPace: huf("20000"),
	};
	assert.equal(
		ruleSentences(numbers({ goals: [limit] })),
		"Your week so far averaged 52. Order less delivery slipped so far, and you can adjust it if it no longer fits.",
	);
	assert.equal(
		ruleSentences(
			numbers({
				complete: true,
				goals: [{ ...limit, label: "I want to cook more." } as WeekGoal],
			}),
		),
		"Your week averaged 52. I want to cook more slipped, and you can adjust it if it no longer fits.",
	);
});

test("rules: the weekly limit with the largest overspend leads", () => {
	const small: WeekGoal = {
		...deliveryOverBy3500,
		goalId: "00000000-0000-4000-9000-000000000003",
		subject: "fast_food",
		over: huf("500"),
	};
	assert.match(
		ruleSentences(numbers({ goals: [small, deliveryOverBy3500] })),
		/Food delivery went over by 3 500 Ft\.$/,
	);
});

const input: WeekLlmInput = {
	complete: true,
	average: 52,
	scoredDays: 6,
	trend: null,
	bestDay: { weekday: "Monday", score: 72 },
	goals: [],
	draft: "Your week averaged 52. Monday was your best day at 72.",
};

test("guard: accepts a clean two-sentence rewrite", () => {
	const r = guardWeekSentences(
		"A steady week that averaged 52. Monday stood out at 72.",
		input,
	);
	assert.equal(r.ok, true);
});

test("guard: rejects three sentences, a banned word and an invented number", () => {
	for (const bad of [
		"One. Two. Three.",
		"That was a bad week averaging 52.",
		"Your week averaged 99.",
	]) {
		assert.equal(guardWeekSentences(bad, input).ok, false, bad);
	}
	assert.equal(guardWeekSentences(null, input).ok, false);
	assert.equal(guardWeekSentences("x".repeat(301), input).ok, false);
	assert.equal(
		guardWeekSentences("**Your** week averaged 52.", input).ok,
		false,
	);
});

test("guard: rejects numbers written as words", () => {
	for (const bad of [
		"Your week averaged fifty-two.",
		"Delivery went over by three thousand forints.",
		"Six of your days were steady, and Monday stood out at 72.",
	]) {
		const r = guardWeekSentences(bad, input);
		assert.equal(r.ok, false, bad);
		assert.match(r.ok ? "" : r.why, /^number not in the week: /);
	}
});

test("guard: a number word the draft uses is kept", () => {
	const withTrend: WeekLlmInput = {
		...input,
		draft: "Your week averaged 52, level with your last three weeks.",
	};
	assert.equal(
		guardWeekSentences(
			"A steady week at 52, level with your last three weeks.",
			withTrend,
		).ok,
		true,
	);
	assert.equal(
		guardWeekSentences(
			"A steady week at 52, level with your last three weeks.",
			input,
		).ok,
		false,
	);
});

const clean = "A steady week that averaged 52. Monday stood out at 72.";

test("compose: null from the model keeps the rules", async () => {
	const r = await composeWeekSentences(numbers({ bestDay: monday72 }), {
		ai: true,
		llm: async () => null,
	});
	assert.equal(r.source, "rules");
});

test("compose: a clean rewrite is used", async () => {
	const r = await composeWeekSentences(numbers({ bestDay: monday72 }), {
		ai: true,
		llm: async () => clean,
	});
	assert.deepEqual(r, { text: clean, source: "llm" });
});

test("compose: a rewrite that fails the guard or throws keeps the rules", async () => {
	for (const llm of [
		async () => "Your week averaged 99.",
		async () => {
			throw new Error("boom");
		},
	] as WeekLlm[]) {
		const r = await composeWeekSentences(numbers(), { ai: true, llm });
		assert.equal(r.source, "rules");
	}
});

test("compose: ai off or no average never calls the model", async () => {
	let calls = 0;
	const llm: WeekLlm = async () => {
		calls++;
		return clean;
	};
	const off = await composeWeekSentences(numbers(), { ai: false, llm });
	const learning = await composeWeekSentences(numbers({ average: null }), {
		ai: true,
		llm,
	});
	assert.equal(off.source, "rules");
	assert.equal(learning.source, "rules");
	assert.equal(calls, 0);
});

test("compose: a model that never answers times out to the rules", async () => {
	const r = await composeWeekSentences(numbers(), {
		ai: true,
		llm: () => new Promise(() => {}),
		timeoutMs: 10,
	});
	assert.equal(r.source, "rules");
});

test("makeWeekLlm: asks the client and returns its sentences", async () => {
	let seen: { task: string; input: unknown } | undefined;
	const client = (async (opts: { task: string; input: unknown }) => {
		seen = opts;
		return { sentences: clean };
	}) as unknown as StructuredClient;
	const llm = makeWeekLlm({ client, isLive: () => true });
	assert.equal(await llm(input, new AbortController().signal), clean);
	assert.deepEqual(seen?.input, input);
	assert.match(seen?.task ?? "", /draft/);
	assert.equal(
		await makeWeekLlm({ client, isLive: () => false })(
			input,
			new AbortController().signal,
		),
		null,
	);
});

test("compose: the model input carries no goal id and no date", async () => {
	const save: WeekGoal = {
		goalId: "00000000-0000-4000-9000-000000000009",
		label: "Save for a trip",
		outcome: "held",
		kind: "save_toward",
		target: huf("200000"),
		by: "2026-12-31",
	};
	let seen: WeekLlmInput | undefined;
	await composeWeekSentences(numbers({ goals: [save] }), {
		ai: true,
		llm: async (i) => {
			seen = i;
			return null;
		},
	});
	assert.ok(seen);
	const json = JSON.stringify(seen);
	assert.ok(!json.includes("2026-12-31"));
	assert.ok(!json.includes(save.goalId));
	assert.equal(guardWeekSentences("Your week averaged 2026.", seen).ok, false);
});
