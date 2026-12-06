import assert from "node:assert/strict";
import { test } from "node:test";
import type { DailyReview } from "@moosa/shared";
import type { StructuredClient } from "../../src/lib/llm-seam";
import {
	composeInsight,
	feelLine,
	guardInsight,
	INSIGHT_TASK,
	insightInput,
	insightLlm,
	insightSchema,
	makeInsightLlm,
	numbersIn,
	numberWordsIn,
} from "../../src/lib/review/insight";

const GOAL = "00000000-0000-4000-9000-000000000001";
const TX = "00000000-0000-4000-8000-000000000001";

const review: DailyReview = {
	date: "2026-12-03",
	stage: "full",
	learning: {
		daysCounted: 42,
		daysNeeded: 7,
		purchasesCounted: 120,
		purchasesNeeded: 10,
	},
	score: 41,
	tier: { key: "yellow", label: "Steady" },
	contributors: [
		{
			key: "goals",
			value: 29,
			weight: 0.4,
			reason: "Delivery pushed weekly limit past pace (12 400 Ft of 10 000 Ft)",
			transactionIds: [TX],
		},
		{
			key: "spending_rhythm",
			value: 45,
			weight: 0.25,
			reason: "Spent 14 900 Ft, 1.6× your usual Thursday",
			transactionIds: [TX],
		},
	],
	insight:
		"Delivery pushed weekly limit past pace. Try tomorrow: give delivery a day off.",
	goalCheckIns: [
		{
			type: "limit",
			goalId: GOAL,
			label: "spend less on delivery",
			subject: "delivery",
			period: "week",
			periodStart: "2026-11-30",
			periodEnd: "2026-12-06",
			cap: { amount: "10000", currency: "HUF" },
			spentSoFar: { amount: "12400", currency: "HUF" },
			evenPaceToDate: { amount: "5714.29", currency: "HUF" },
			yesterday: { amount: "6200", currency: "HUF" },
			yesterdayShareOfCap: 0.62,
			status: "over_cap",
			todayRoom: { amount: "0", currency: "HUF" },
			daysLeft: 3,
			transactionIds: [TX],
		},
	],
	todaysRoom: {
		goalId: GOAL,
		label: "delivery",
		amount: { amount: "0", currency: "HUF" },
		daysLeft: 3,
	},
};

const input = insightInput(review);
assert.ok(input);

const GOOD =
	"A deadline night ended with delivery, which used 62% of this week's limit. Try tomorrow: plan dinner before the evening rush.";

test("LLM input holds the breakdown only", () => {
	assert.deepEqual(Object.keys(input).sort(), [
		"contributors",
		"draft",
		"goalCheckIns",
		"score",
		"stage",
		"tier",
		"todaysRoom",
	]);
	const json = JSON.stringify(input);
	assert.ok(!json.includes(TX), "no transaction ids");
	assert.ok(!json.includes("transactionIds"));
	assert.equal(
		insightInput({ ...review, stage: "learning", score: null, tier: null }),
		null,
	);
});

test("numbersIn normalises thousands separators and decimals", () => {
	assert.deepEqual(numbersIn("12,400 Ft and 1.6× and 62% and 3.0"), [
		"12400",
		"1.6",
		"62",
		"3",
	]);
});

test("guard accepts a friendly insight using breakdown numbers", () => {
	assert.deepEqual(guardInsight(GOOD, input), { ok: true, text: GOOD });
	const withAmount =
		"Delivery went to 12,400 Ft against a 10,000 Ft week. Try tomorrow: cook something simple.";
	assert.equal(guardInsight(withAmount, input).ok, true);
	// The reasons write amounts the app's way ("12 400 Ft"); echoed as is, too.
	const spaced =
		"Delivery went to 12 400 Ft against a 10 000 Ft week. Try tomorrow: cook something simple.";
	assert.equal(guardInsight(spaced, input).ok, true);
});

test("guard rejects numbers that are not in the breakdown", () => {
	const r = guardInsight(
		"You spent 15,000 Ft on delivery. Try tomorrow: cook at home.",
		input,
	);
	assert.deepEqual(r, { ok: false, why: "number not in the breakdown: 15000" });
	assert.equal(
		guardInsight("Three of 7 days were over. Try tomorrow: rest.", input).ok,
		false,
	);
});

test("guard rejects numbers written as words", () => {
	for (const text of [
		"Delivery took three thousand forints of your limit. Try tomorrow: cook.",
		"You ordered delivery twice in five days. Try tomorrow: plan dinner early.",
		"Twenty-five percent went on delivery. Try tomorrow: cook.",
	]) {
		const r = guardInsight(text, input);
		assert.equal(r.ok, false, text);
		assert.match(r.ok ? "" : r.why, /^number not in the breakdown: /);
	}
	assert.deepEqual(
		guardInsight(
			"Delivery took three thousand forints. Try tomorrow: cook.",
			input,
		),
		{ ok: false, why: "number not in the breakdown: three" },
	);
});

test("guard keeps 'one' and number words the input itself uses", () => {
	const one =
		"A deadline night ended with delivery. Try tomorrow: pick one simple dinner.";
	assert.equal(guardInsight(one, input).ok, true);
	const withDraftWord = {
		...input,
		draft: "Two late delivery orders shaped the day. Try tomorrow: cook.",
	};
	assert.equal(
		guardInsight(
			"Two late delivery orders shaped the day. Try tomorrow: plan dinner early.",
			withDraftWord,
		).ok,
		true,
	);
});

test("numberWordsIn finds spelled-out numbers only as whole words", () => {
	assert.deepEqual(
		numberWordsIn("Twenty-five, often seven, a weighty dozen, one"),
		["twenty", "five", "seven", "dozen"],
	);
});

test("guard rejects shaming, diet and body words", () => {
	for (const text of [
		"A bad day for delivery. Try tomorrow: cook.",
		"Delivery is full of calories. Try tomorrow: cook.",
		"Watch your weight and skip delivery. Try tomorrow: cook.",
		"You should feel guilty. Try tomorrow: cook.",
	])
		assert.equal(guardInsight(text, input).ok, false, text);
});

test("guard needs a try tomorrow, English, short, plain text", () => {
	assert.equal(guardInsight("Delivery pushed the week over.", input).ok, false);
	assert.equal(
		guardInsight("Ma a kiszállítás sok volt. Try tomorrow: főzz.", input).ok,
		false,
	);
	assert.equal(
		guardInsight("One. Two. Three. Four. Try tomorrow: rest.", input).ok,
		false,
	);
	assert.equal(
		guardInsight("**Delivery** ran high. Try tomorrow: rest.", input).ok,
		false,
	);
	assert.equal(
		guardInsight(`${"word ".repeat(90)}. Try tomorrow: rest.`, input).ok,
		false,
	);
	assert.equal(guardInsight("", input).ok, false);
	assert.equal(guardInsight(null, input).ok, false);
});

test("composeInsight uses a guarded LLM answer", async () => {
	const r = await composeInsight(review, async () => GOOD);
	assert.deepEqual(r, { text: GOOD, source: "llm" });
});

test("composeInsight falls back silently on error, timeout and guard failure", async () => {
	const fallback = { text: review.insight, source: "rules" };
	assert.deepEqual(
		await composeInsight(review, async () => {
			throw new Error("boom");
		}),
		fallback,
	);
	let aborted = false;
	const slow = (_: unknown, signal: AbortSignal) =>
		new Promise<string>((resolve) => {
			signal.addEventListener("abort", () => {
				aborted = true;
			});
			setTimeout(() => resolve(GOOD), 500);
		});
	const t0 = Date.now();
	assert.deepEqual(await composeInsight(review, slow, 50), fallback);
	assert.ok(Date.now() - t0 < 400, "did not wait for the slow LLM");
	assert.ok(aborted, "the slow call was aborted");
	assert.deepEqual(
		await composeInsight(
			review,
			async () => "You spent 99,999 Ft. Try tomorrow: rest.",
		),
		fallback,
	);
	assert.deepEqual(await composeInsight(review, async () => null), fallback);
});

test("composeInsight never calls the LLM while learning", async () => {
	let called = false;
	const learning: DailyReview = {
		...review,
		stage: "learning",
		score: null,
		tier: null,
		contributors: [],
		insight: "Learning you, day 3 of 7.",
	};
	const r = await composeInsight(learning, async () => {
		called = true;
		return GOOD;
	});
	assert.equal(called, false);
	assert.deepEqual(r, { text: "Learning you, day 3 of 7.", source: "rules" });
});

// --- Real client wiring (#7), with an injected fake client ---

type FakeCall = Parameters<StructuredClient>[0];

function fakeClient(reply: unknown | "fallback" | Error | "never") {
	const calls: FakeCall[] = [];
	const client = (async (opts: FakeCall) => {
		calls.push(opts);
		if (reply instanceof Error) throw reply;
		if (reply === "never") return new Promise(() => {});
		if (reply === "fallback") return opts.fallback;
		return reply;
	}) as StructuredClient;
	return { client, calls };
}

const live = () => true;
const rulesInsight = { text: review.insight, source: "rules" };

test("wired insight: valid text is used and only the breakdown is sent", async () => {
	const { client, calls } = fakeClient({ insight: GOOD });
	const r = await composeInsight(
		review,
		makeInsightLlm({ client, isLive: live }),
	);
	assert.deepEqual(r, { text: GOOD, source: "llm" });
	assert.equal(calls.length, 1);
	assert.equal(calls[0].task, INSIGHT_TASK);
	assert.equal(calls[0].schema, insightSchema);
	assert.deepEqual(calls[0].input, input);
});

test("wired insight: guard failures fall back to the engine's insight", async () => {
	for (const text of [
		"You spent 15,000 Ft on delivery. Try tomorrow: cook at home.",
		"A bad day for delivery. Try tomorrow: cook.",
		`${"Delivery ran high again today. ".repeat(14)}Try tomorrow: rest.`,
		"Delivery pushed the week past its limit.",
	]) {
		const { client } = fakeClient({ insight: text });
		assert.deepEqual(
			await composeInsight(review, makeInsightLlm({ client, isLive: live })),
			rulesInsight,
			text,
		);
	}
});

test("wired insight: client fallback, throw and timeout fall back", async () => {
	for (const reply of ["fallback", new Error("down")] as const) {
		const { client } = fakeClient(reply);
		assert.deepEqual(
			await composeInsight(review, makeInsightLlm({ client, isLive: live })),
			rulesInsight,
		);
	}
	const { client } = fakeClient("never");
	const t0 = Date.now();
	assert.deepEqual(
		await composeInsight(review, makeInsightLlm({ client, isLive: live }), 50),
		rulesInsight,
	);
	assert.ok(Date.now() - t0 < 400);
});

test("wired insight: mock mode makes no call; isLive follows the key", async () => {
	const { client, calls } = fakeClient({ insight: GOOD });
	assert.deepEqual(
		await composeInsight(
			review,
			makeInsightLlm({ client, isLive: () => false }),
		),
		rulesInsight,
	);
	assert.equal(calls.length, 0);
	const key = process.env.MISTRAL_API_KEY;
	try {
		delete process.env.MISTRAL_API_KEY;
		assert.equal(insightLlm.isLive, false);
		process.env.MISTRAL_API_KEY = "x";
		assert.equal(insightLlm.isLive, true);
	} finally {
		if (key === undefined) delete process.env.MISTRAL_API_KEY;
		else process.env.MISTRAL_API_KEY = key;
	}
});

test("wired insight: learning stage makes no call", async () => {
	const { client, calls } = fakeClient({ insight: GOOD });
	const learning: DailyReview = {
		...review,
		stage: "learning",
		score: null,
		tier: null,
		contributors: [],
		insight: "Learning you, day 3 of 7.",
	};
	const r = await composeInsight(
		learning,
		makeInsightLlm({ client, isLive: live }),
	);
	assert.equal(calls.length, 0);
	assert.equal(r.source, "rules");
});

// #66: the morning check-in, feel and tags only.
const ROUGH = { feel: "rough", tags: ["tired", "stressed"] } as const;
const roughInput = insightInput(review, [], [], {
	feel: ROUGH.feel,
	tags: [...ROUGH.tags],
});

test("the check-in goes in as feel and tags, with nothing else", () => {
	assert.ok(roughInput);
	assert.deepEqual(roughInput.dayFeel, {
		feel: "rough",
		tags: ["tired", "stressed"],
	});
	assert.ok(INSIGHT_TASK.includes("dayFeel"));
	assert.equal(insightInput(review)?.dayFeel, undefined);
});

test("with a check-in, the guard wants it reflected and never as the cause", () => {
	assert.ok(roughInput);
	const ok = guardInsight(
		"A tiring, stressful day, and delivery used 62% of this week's limit. Try tomorrow: plan dinner early.",
		roughInput,
	);
	assert.ok(ok.ok, JSON.stringify(ok));
	assert.deepEqual(guardInsight(GOOD, roughInput), {
		ok: false,
		why: "does not reflect the check-in",
	});
	const blames = guardInsight(
		"You ordered delivery because you were tired and stressed. Try tomorrow: plan dinner early.",
		roughInput,
	);
	assert.equal(blames.ok, false);
	assert.ok(guardInsight(GOOD, input).ok, "no check-in, no new rule");
});

test("feelLine reflects the day in the user's words", () => {
	assert.equal(
		feelLine({ feel: "rough", tags: ["tired", "stressed"] }),
		"You called it a rough day: tired and stressed.",
	);
	assert.equal(
		feelLine({ feel: "okay", tags: [] }),
		"You called it an okay day.",
	);
	assert.equal(
		feelLine({ feel: "great", tags: ["social", "calm", "special"] }),
		"You called it a great day: social, calm and special.",
	);
});

test("composeInsight falls back to the engine's text with the check-in first", async () => {
	const r = await composeInsight(review, async () => GOOD, 1000, [], [], {
		feel: "rough",
		tags: ["tired"],
	});
	assert.equal(r.source, "rules");
	assert.equal(r.text, `You called it a rough day: tired. ${review.insight}`);
});

// #237: specific, never generic.
const withPurchases = insightInput(review, [], [], undefined, [
	{ merchant: "Wolt", category: "delivery", lateNight: false },
]);
assert.ok(withPurchases);
const specificInput = {
	...withPurchases,
	draft:
		"Delivery at Wolt pushed the week past its pace. Try tomorrow: keep delivery under 1 500 Ft and the week stays on pace.",
};

test("guard rejects alerts, notifications and 'room'", () => {
	for (const text of [
		"Delivery at Wolt ran high. Try tomorrow: set a small alert for delivery.",
		"Delivery at Wolt ran high. Try tomorrow: keep room for other things.",
		"Delivery at Wolt ran high. Try tomorrow: turn on a notification for delivery.",
	]) {
		const r = guardInsight(text, specificInput);
		assert.deepEqual(r, { ok: false, why: "names a feature or jargon" }, text);
	}
});

test("guard rejects a text that drops every name the draft used", () => {
	assert.deepEqual(
		guardInsight(
			"A busy evening shaped the day. Try tomorrow: cook something simple.",
			specificInput,
		),
		{ ok: false, why: "lost the specifics" },
	);
});

test("guard rejects an added step, and a missing one", () => {
	const noStep = {
		...specificInput,
		draft: "A quiet day: just Wolt, 3 000 Ft.",
	};
	assert.deepEqual(
		guardInsight(
			"Just Wolt today. Try tomorrow: cook something simple.",
			noStep,
		),
		{ ok: false, why: "added a step" },
	);
	assert.equal(guardInsight("Just Wolt today.", noStep).ok, true);
	assert.deepEqual(guardInsight("Delivery at Wolt ran high.", specificInput), {
		ok: false,
		why: "no try tomorrow",
	});
});

test("guard accepts a specific reworded text", () => {
	const text =
		"Wolt took the week past its delivery pace. Try tomorrow: keep delivery under 1 500 Ft and the week stays on pace.";
	assert.deepEqual(guardInsight(text, specificInput), { ok: true, text });
});
