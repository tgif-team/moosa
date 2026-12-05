import assert from "node:assert/strict";
import { test } from "node:test";
import { type DailyReview, moosaAnswerSchema } from "@moosa/shared";
import type { Answer } from "../../src/lib/decide";
import {
	ASK_AI_OFF,
	ASK_BUSY,
	ASK_FALLBACK,
	ASK_LIMIT,
	ASK_NO_ADVICE,
	ASK_REDIRECT,
	ASK_TOO_LONG,
	ASK_WINDOW_MS,
	type AskDeps,
	askMoosa,
	buildPack,
	guardAnswer,
	recentQuestions,
} from "../../src/lib/moosa/ask";
import type { NowContext } from "../../src/lib/moosa/now";

const now = {
	at: "2026-12-05T17:00:00.000Z",
	context: {
		weekday: "Saturday",
		timeOfDay: "evening",
		hoursBooked: 6,
		lastEventEnd: null,
		workoutToday: true,
		hoursSinceLastFoodPurchase: 5,
		deadlineWithin48h: false,
	},
	goals: [{ id: "g1", type: "limit", words: "less delivery this week" }],
	spentToday: { amount: "2300.00", currency: "HUF" },
	nudgesToday: 0,
	similar: {
		matched: 3,
		of: 4,
		outcome: "delivery",
		label: "3 of your last 4 long Saturdays",
		longDay: true,
	},
} as unknown as NowContext;

const review = {
	date: "2026-12-04",
	score: 41,
	tier: { label: "Off track" },
	stage: "calibrated",
	insight: "x",
	contributors: [
		{ key: "goals", value: -12, reason: "Delivery went over the limit" },
	],
	goalCheckIns: [
		{
			type: "limit",
			goalId: "g1",
			label: "Delivery",
			subject: "delivery",
			period: "week",
			periodEnd: "2026-12-06",
			cap: { amount: "10000.00", currency: "HUF" },
			spentSoFar: { amount: "7700.00", currency: "HUF" },
			yesterday: { amount: "4890.00", currency: "HUF" },
			yesterdayShareOfCap: 0.489,
			status: "at_risk",
			todayRoom: { amount: "1150.00", currency: "HUF" },
			daysLeft: 2,
		},
	],
	todaysRoom: null,
} as unknown as DailyReview;

const week = [
	{ date: "2026-12-03", stage: "calibrated", score: 72, tier: null },
	{ date: "2026-12-04", stage: "calibrated", score: 41, tier: null },
] as never;

const pack = buildPack(now, review, week, ["I order in after training"]);

const topic = (choice: string, confidence = 0.9) =>
	(async () => ({
		topic: { type: "choice", choice, confidence, probabilities: {} },
	})) as unknown as AskDeps["decide"];

function fakes(over: Partial<AskDeps> = {}) {
	const calls = {
		asked: [] as Record<string, unknown>[],
		sent: [] as string[],
	};
	const deps: Partial<AskDeps> = {
		allow: async () => true,
		aiOn: async () => true,
		decide: topic("own"),
		loadPack: async () => pack,
		ask: async (input) => {
			calls.asked.push(input);
			return {
				kind: "answer",
				body: "Delivery took 4 890 Ft of your 10 000 Ft weekly limit yesterday.",
			};
		},
		deliver: async (_u, c) => {
			calls.sent.push(c);
		},
		...over,
	};
	return { calls, deps };
}

const sentBody = (calls: { sent: string[] }) =>
	moosaAnswerSchema.parse(JSON.parse(calls.sent[0])).body;

test("the pack holds the day's amounts and no dates or private text", () => {
	assert.ok(pack.yesterday);
	const limit = (pack.yesterday.goalCheckIns as Record<string, unknown>[])[0];
	assert.equal(limit.yesterday, "4890.00");
	assert.equal(limit.leftInPeriod, "2300.00");
	assert.ok(!("overBy" in limit));
	const over = buildPack(
		now,
		{
			...review,
			goalCheckIns: [
				{ ...review.goalCheckIns[0], spentSoFar: { amount: "11530.00" } },
			],
		} as unknown as DailyReview,
		[],
		[],
	);
	assert.ok(over.yesterday);
	const overLimit = (
		over.yesterday.goalCheckIns as Record<string, unknown>[]
	)[0];
	assert.equal(overLimit.overBy, "1530.00");
	const drift = buildPack(
		now,
		{
			...review,
			goalCheckIns: [
				{
					...review.goalCheckIns[0],
					spentSoFar: { amount: "5110.00" },
					todayRoom: { amount: "698.57" },
					daysLeft: 7,
					periodEnd: "2026-12-13",
				},
			],
		} as unknown as DailyReview,
		[],
		[],
	);
	assert.equal(
		(
			drift.yesterday?.goalCheckIns as Record<string, unknown>[] | undefined
		)?.[0]?.leftInPeriod,
		"4890.00",
	);
	const fresh = buildPack(
		now,
		{
			...review,
			date: "2026-12-06",
			goalCheckIns: [
				{
					...review.goalCheckIns[0],
					spentSoFar: { amount: "11530.00" },
					todayRoom: { amount: "1428.57" },
					daysLeft: 7,
				},
			],
		} as unknown as DailyReview,
		[],
		[],
	);
	assert.equal(
		(
			fresh.yesterday?.goalCheckIns as Record<string, unknown>[] | undefined
		)?.[0]?.leftInPeriod,
		"10000.00",
	);
	assert.deepEqual(
		pack.week.map((d) => [d.day, d.score]),
		[
			["Thursday", 72],
			["Friday", 41],
		],
	);
	assert.equal(pack.now.usuallyNowEvidence, "3 of your last 4 long Saturdays");
	const json = JSON.stringify(pack);
	assert.ok(!/\d{4}-\d{2}-\d{2}/.test(json));
	assert.ok(!json.includes("insight"));
	assert.equal(buildPack(now, null, [], []).yesterday, null);
});

test("an answer from the user's data is sent with its real amounts", async () => {
	const { calls, deps } = fakes();
	const body = await askMoosa("u1", " Why was yesterday red? ", deps);
	assert.match(body ?? "", /4 890 Ft/);
	assert.equal(sentBody(calls), body);
	assert.equal(calls.asked[0].question, "Why was yesterday red?");
	assert.deepEqual(calls.asked[0].yesterday, pack.yesterday);
});

test("a number that is not in the pack drops the answer", async () => {
	const { calls, deps } = fakes({
		ask: async () => ({ kind: "answer", body: "You spent 9 999 Ft." }),
	});
	assert.equal(await askMoosa("u1", "How much?", deps), ASK_FALLBACK);
	assert.equal(sentBody(calls), ASK_FALLBACK);
	assert.ok(guardAnswer("3000 Ft fits.", "Can I spend 3000 Ft?", pack));
	assert.ok(!guardAnswer("3000 Ft fits.", "Can I spend it?", pack));
	assert.ok(!guardAnswer("That was a bad day.", "q", pack));
	assert.ok(!guardAnswer("x".repeat(501), "q", pack));
	assert.ok(!guardAnswer("A deadline in 48 hours.", "q", pack));
});

test("no data is said in the model's words, off topic gets the redirect", async () => {
	const noData = fakes({
		ask: async () => ({
			kind: "no_data",
			body: "I can't see your rent, only your everyday purchases.",
		}),
	});
	assert.match(
		(await askMoosa("u1", "What is my rent?", noData.deps)) ?? "",
		/can't see/,
	);
	const offTopic = fakes({
		ask: async () => ({ kind: "off_topic", body: "Paris." }),
	});
	assert.equal(
		await askMoosa("u1", "Capital of France?", offTopic.deps),
		ASK_REDIRECT,
	);
});

test("Clef's topic decides before the model is asked", async () => {
	const other = fakes({ decide: topic("other") });
	assert.equal(
		await askMoosa("u1", "Tell me a joke", other.deps),
		ASK_REDIRECT,
	);
	assert.equal(other.calls.asked.length, 0);
	const advice = fakes({ decide: topic("advice") });
	assert.equal(
		await askMoosa("u1", "Should I buy bitcoin?", advice.deps),
		ASK_NO_ADVICE,
	);
	assert.equal(advice.calls.asked.length, 0);
	const unsure = fakes({ decide: topic("other", 0.2) });
	assert.match((await askMoosa("u1", "hm?", unsure.deps)) ?? "", /4 890/);
});

test("model off, a crash and a failed delivery all stay calm", async () => {
	const off = fakes({ ask: async () => null });
	assert.equal(await askMoosa("u1", "Why?", off.deps), ASK_FALLBACK);
	const crash = fakes({
		loadPack: async () => {
			throw new Error("db down");
		},
	});
	assert.equal(await askMoosa("u1", "Why?", crash.deps), ASK_FALLBACK);
	assert.equal(sentBody(crash.calls), ASK_FALLBACK);
	const undelivered = fakes({
		deliver: async () => {
			throw new Error("dotwire down");
		},
	});
	assert.match((await askMoosa("u1", "Why?", undelivered.deps)) ?? "", /4 890/);
});

test("the AI setting off, a long question and an empty one reach no model", async () => {
	let decided = 0;
	const counting = (async () => {
		decided++;
		return {} as Record<string, Answer>;
	}) as unknown as AskDeps["decide"];
	const aiOff = fakes({ aiOn: async () => false, decide: counting });
	assert.equal(await askMoosa("u1", "Why?", aiOff.deps), ASK_AI_OFF);
	const long = fakes({ decide: counting });
	assert.equal(await askMoosa("u1", "a".repeat(301), long.deps), ASK_TOO_LONG);
	const empty = fakes({ decide: counting });
	assert.equal(await askMoosa("u1", "   ", empty.deps), null);
	assert.equal(empty.calls.sent.length, 0);
	assert.equal(decided, 0);
	assert.equal(aiOff.calls.asked.length + long.calls.asked.length, 0);
});

test("the rate limit counts the user's own recent messages", async () => {
	const at = new Date(1_700_000_000_000);
	const msg = (senderId: string, ago: number) => ({
		senderId,
		time: new Date(at.getTime() - ago).toISOString(),
	});
	const mine = Array.from({ length: ASK_LIMIT }, (_, i) => msg("u", i));
	const noise = [
		msg("moosa", 1),
		msg("system", 1),
		msg("other", 1),
		msg("u", ASK_WINDOW_MS + 1),
	];
	assert.equal(recentQuestions([...mine, ...noise], "u", at), ASK_LIMIT);
	assert.ok(recentQuestions([...mine, ...noise], "u", at) <= ASK_LIMIT);
	assert.ok(recentQuestions([...mine, msg("u", 9)], "u", at) > ASK_LIMIT);
	const busy = fakes({ allow: async () => false });
	assert.equal(await askMoosa("u1", "Why?", busy.deps), ASK_BUSY);
	assert.equal(busy.calls.asked.length, 0);
});
