import assert from "node:assert/strict";
import { test } from "node:test";
import {
	askEnvelope,
	type DailyReview,
	type Goal,
	MOOSA_QUESTION_MAX,
	moosaAnswerSchema,
	moosaProposalSchema,
} from "@moosa/shared";
import type { Answer } from "../../src/lib/decide";
import { maskPeople } from "../../src/lib/money/store";
import { ASK_WHICH_KIND } from "../../src/lib/moosa/act";
import {
	ASK_AI_OFF,
	ASK_BUSY,
	ASK_FALLBACK,
	ASK_GOAL_CLARIFY,
	ASK_LIMIT,
	ASK_NO_ADVICE,
	ASK_NO_DATA,
	ASK_NOT_IN_DATA,
	ASK_REDIRECT,
	ASK_TOO_LONG,
	ASK_WINDOW_MS,
	type AskDeps,
	type AskReply,
	answerFor,
	askMoosa,
	buildPack,
	guardAnswer,
	HISTORY_GAP_MS,
	HISTORY_MAX_TURNS,
	NO_ACTION,
	NO_LOOKUP,
	NO_REFS,
	recentHistory,
	recentQuestions,
	shortAmounts,
	suggestionsFor,
	todayPending,
	type ViewedRow,
} from "../../src/lib/moosa/ask";
import { runLookup } from "../../src/lib/moosa/lookup";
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
		thread: async () => [],
		aiOn: async () => true,
		decide: topic("own"),
		loadPack: async () => ({ pack, refs: NO_REFS }),
		ask: async (input) => {
			calls.asked.push(input);
			return {
				kind: "answer",
				body: "Delivery took 4 890 Ft of your 10 000 Ft weekly limit yesterday.",
				lookup: NO_LOOKUP,
				action: NO_ACTION,
			};
		},
		deliver: async (_u, c) => {
			calls.sent.push(c);
		},
		reportData: async () => ({
			rows: [],
			firstDay: null,
			days: new Map(),
			specialDays: [],
		}),
		...over,
	};
	return { calls, deps };
}

const sentBody = (calls: { sent: string[] }) =>
	moosaAnswerSchema.parse(JSON.parse(calls.sent[0])).body;

const sent = (calls: { sent: string[] }) =>
	moosaAnswerSchema.parse(JSON.parse(calls.sent[0]));

const at = new Date("2026-12-05T17:00:00.000Z");
const ago = (ms: number) => new Date(at.getTime() - ms).toISOString();
const mine = (seq: number, ms: number, content: string) => ({
	seq,
	senderId: "u1",
	time: ago(ms),
	content,
});
const moosa = (seq: number, ms: number, body: string) => ({
	seq,
	senderId: "moosa",
	time: ago(ms),
	content: JSON.stringify({ type: "answer", body }),
});

test("history is the run of close messages before the question", () => {
	const thread = [
		mine(1, 60 * 60_000, "old question"),
		moosa(2, 59 * 60_000, "old answer"),
		mine(3, 4 * 60_000, "Why was yesterday red?"),
		moosa(4, 3 * 60_000, "Delivery went over."),
		{
			seq: 5,
			senderId: "system",
			time: ago(2 * 60_000),
			content: '{"type":"refresh"}',
		},
		{
			seq: 6,
			senderId: "moosa",
			time: ago(60_000),
			content: '{"v":1,"kind":"nudge"}',
		},
		mine(7, 0, "why?"),
	];
	assert.deepEqual(recentHistory(thread.reverse(), "u1", at, 7), [
		{ from: "user", text: "Why was yesterday red?" },
		{ from: "moosa", text: "Delivery went over." },
	]);
	assert.deepEqual(
		recentHistory([mine(1, HISTORY_GAP_MS + 1, "x")], "u1", at),
		[],
	);
	assert.equal(
		recentHistory(
			[mine(1, HISTORY_GAP_MS + 1, "x")],
			"u1",
			at,
			undefined,
			undefined,
			HISTORY_GAP_MS + 2,
		).length,
		1,
	);
});

test("history is capped by turns and by characters", () => {
	const many = Array.from({ length: 10 }, (_, i) =>
		mine(i + 1, (10 - i) * 1000, `q${i}`),
	);
	const turns = recentHistory(many, "u1", at);
	assert.equal(turns.length, HISTORY_MAX_TURNS);
	assert.equal(turns.at(-1)?.text, "q9");
	const long = [mine(1, 2000, "a".repeat(700)), mine(2, 1000, "b".repeat(700))];
	assert.deepEqual(
		recentHistory(long, "u1", at).map((t) => t.text[0]),
		["b"],
	);
});

test("the model and the topic check both get the history", async () => {
	const seen: Record<string, unknown>[] = [];
	const decide = (async (req: { state: Record<string, unknown> }) => {
		seen.push(req.state);
		return {
			topic: {
				type: "choice",
				choice: "own",
				confidence: 0.9,
				probabilities: {},
			},
		};
	}) as unknown as AskDeps["decide"];
	const { calls, deps } = fakes({
		decide,
		thread: async () => [
			mine(3, 60_000, "Why was yesterday red?"),
			moosa(4, 30_000, "Delivery went over."),
			mine(5, 0, "why?"),
		],
	});
	await askMoosa("u1", "why?", deps, at, 5);
	assert.deepEqual(calls.asked[0].history, [
		{ from: "user", text: "Why was yesterday red?" },
		{ from: "moosa", text: "Delivery went over." },
	]);
	assert.deepEqual(seen[0], {
		message: "why?",
		earlier: ["Why was yesterday red?"],
	});
});

test("a thread that cannot be read still gets an answer", async () => {
	const { calls, deps } = fakes({ thread: async () => [] });
	assert.match((await askMoosa("u1", "Why?", deps, at)) ?? "", /4 890/);
	assert.deepEqual(calls.asked[0].history, []);
});

test("the pack holds the day's amounts and no ids or private text", () => {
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
	assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/.test(json));
	assert.deepEqual(
		pack.week.map((d) => [d.day, d.date, d.score]),
		[
			["Thursday", "2026-12-03", 72],
			["Friday", "2026-12-04", 41],
		],
	);
	assert.ok(!json.includes("insight"));
	assert.equal(buildPack(now, null, [], []).yesterday, null);
});

test("goals reach the model as their parts, not one sentence", () => {
	const money = (amount: string) => ({ amount, currency: "HUF" as const });
	const goals = buildPack(
		now,
		null,
		[],
		[],
		[
			{
				id: "g1",
				type: "limit",
				originalWords: "car maintenance, 15000 less per week",
				subject: "car_maintenance",
				cap: money("15000.00"),
				period: "week",
			},
			{
				id: "g2",
				type: "swap",
				originalWords: "Better food on gym days",
				situation: "after training",
				avoid: "fast food",
				prefer: "a cooked meal",
			},
			{
				id: "g3",
				type: "save_toward",
				originalWords: "New phone by summer",
				target: money("200000.00"),
				by: "2027-06-21",
			},
		],
	).goals;
	assert.deepEqual(goals, [
		{
			ref: "g1",
			title: "car maintenance, 15000 less per week",
			type: "limit",
			subject: "car maintenance",
			cap: "15000.00",
			currency: "HUF",
			period: "week",
		},
		{
			ref: "g2",
			title: "Better food on gym days",
			type: "swap",
			situation: "after training",
			avoid: "fast food",
			prefer: "a cooked meal",
		},
		{
			ref: "g3",
			title: "New phone by summer",
			type: "save_toward",
			target: "200000.00",
			currency: "HUF",
			by: "2027-06-21",
		},
	]);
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
		ask: async () => ({
			kind: "answer",
			body: "You spent 9 999 Ft.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.equal(await askMoosa("u1", "How much?", deps), ASK_FALLBACK);
	assert.equal(sentBody(calls), ASK_FALLBACK);
	assert.ok(!guardAnswer("3000 Ft fits.", pack));
	assert.ok(guardAnswer("You have 2 300 Ft left.", pack));
	assert.ok(!guardAnswer("That was a bad day.", pack));
	assert.ok(!guardAnswer("x".repeat(601), pack));
	assert.ok(!guardAnswer("A deadline in 48 hours.", pack));
	assert.ok(
		!guardAnswer("That was 12 Ft.", { items: [{ ref: "p12", amount: 5 }] }),
	);
	assert.ok(
		guardAnswer("That was 12 Ft.", { items: [{ ref: "p12", amount: 12 }] }),
	);
});

test("the guard accepts whole forints of a pack amount and nothing else", () => {
	const odd = buildPack(
		now,
		{
			...review,
			goalCheckIns: [
				{
					...(review.goalCheckIns[0] as object),
					todayRoom: { amount: "3333.33", currency: "HUF" },
				},
			],
		} as unknown as DailyReview,
		week,
		[],
	);
	assert.ok(guardAnswer("You have 3 333 Ft for today.", odd));
	assert.ok(!guardAnswer("You have 3 334 Ft for today.", odd));
});

test("no data is said in the model's words, off topic gets the redirect", async () => {
	const noData = fakes({
		ask: async () => ({
			kind: "no_data",
			body: "I can't see your rent, only your everyday purchases.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.match(
		(await askMoosa("u1", "What is my rent?", noData.deps)) ?? "",
		/can't see/,
	);
	const offTopic = fakes({
		ask: async () => ({
			kind: "off_topic",
			body: "Paris.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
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

const coffee = {
	type: "limit",
	originalWords: "coffee",
	subject: "coffee",
	cap: { amount: "5000", currency: "HUF" },
	period: "week",
} as const;

const goalAct = () => ({
	kind: "act" as const,
	body: "x",
	lookup: NO_LOOKUP,
	action: { ...NO_ACTION, type: "goal_draft" as const },
});

test("a goal request is drafted in the thread", async () => {
	const f = fakes({
		decide: topic("goal"),
		ask: async () => goalAct(),
		draft: async () => ({ goals: [coffee] }),
	});
	await askMoosa("u1", "less coffee please", f.deps, at);
	const card = moosaProposalSchema.parse(JSON.parse(f.calls.sent[0]));
	assert.equal(card.action.type, "goal_add");
	const ask = fakes({
		ask: async () => goalAct(),
		draft: async () => ({ followUp: "By when?" }),
	});
	assert.equal(
		await askMoosa("u1", "save some money", ask.deps, at),
		"By when?",
	);
	assert.equal(sent(ask.calls).body, "By when?");
});

test("a drafter follow-up is guarded before it is sent", async () => {
	const bad = fakes({
		ask: async () => goalAct(),
		draft: async () => ({ followUp: "Try saving 987654 Ft." }),
	});
	assert.equal(
		await askMoosa("u1", "save some money", bad.deps, at),
		ASK_GOAL_CLARIFY,
	);
	assert.equal(sent(bad.calls).body, ASK_GOAL_CLARIFY);
	assert.equal(sent(bad.calls).reason, "clarify");
	const guarded = await answerFor("u1", "save some money", bad.deps, at);
	assert.equal(guarded.by, "guard");
	const echo = fakes({
		ask: async () => goalAct(),
		draft: async () => ({
			followUp: "By when would you like to have 100 000 Ft saved?",
		}),
	});
	await askMoosa("u1", "save 100 000 Ft for a trip", echo.deps, at);
	assert.equal(sent(echo.calls).reason, "clarify");
	assert.equal(
		sent(echo.calls).body,
		"By when would you like to have 100 000 Ft saved?",
	);
	const passed = await answerFor(
		"u1",
		"save 100 000 Ft for a trip",
		echo.deps,
		at,
	);
	assert.equal(passed.by, "mistral");
	const own = fakes({
		ask: async () => goalAct(),
		draft: async () => ({
			followUp: "How much a week would you like to spend on coffee?",
		}),
	});
	await askMoosa("u1", "less coffee", own.deps, at);
	assert.equal(sent(own.calls).reason, "clarify");
});

test("a card that does not fit its shape is not sent", async () => {
	const f = fakes({
		decide: topic("goal"),
		ask: async () => goalAct(),
		draft: async () => ({
			goals: [{ ...coffee, subject: "c".repeat(400) }],
		}),
	});
	await askMoosa("u1", "less coffee please", f.deps, at);
	assert.equal(f.calls.sent.length, 1);
	const answer = sent(f.calls);
	assert.equal(answer.body, ASK_FALLBACK);
	assert.equal(answer.reason, "blocked");
});

test("a goal request still works when the model is down", async () => {
	let drafted = 0;
	const f = fakes({
		decide: topic("goal"),
		ask: async () => null,
		draft: async () => {
			drafted++;
			return { goals: [coffee] };
		},
	});
	await askMoosa("u1", "less coffee please", f.deps, at);
	assert.equal(drafted, 1);
	assert.equal(
		moosaProposalSchema.parse(JSON.parse(f.calls.sent[0])).action.type,
		"goal_add",
	);
	const own = fakes({ ask: async () => null });
	assert.equal(
		await askMoosa("u1", "less coffee please", own.deps, at),
		ASK_FALLBACK,
	);
});

test("a goal card is replayed as the goal", () => {
	const thread = [
		{
			seq: 2,
			senderId: "moosa",
			time: ago(50_000),
			content: JSON.stringify({
				type: "proposal",
				asked: 1,
				body: "Add this goal?",
				title: "At most 5 000 Ft a week on coffee",
				detail: null,
				confirm: "Add it",
				action: { type: "goal_add", goal: coffee },
			}),
		},
	];
	assert.deepEqual(recentHistory(thread, "u1", at), [
		{
			from: "moosa",
			text: JSON.stringify([
				{
					type: "limit",
					subject: "coffee",
					cap: { amount: "5000", currency: "HUF" },
					period: "week",
				},
			]),
		},
	]);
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
	const msg = (senderId: string, ago: number) => ({
		senderId,
		time: new Date(at.getTime() - ago).toISOString(),
	});
	const own = Array.from({ length: ASK_LIMIT }, (_, i) => msg("u", i));
	const noise = [
		msg("moosa", 1),
		msg("system", 1),
		msg("other", 1),
		msg("u", ASK_WINDOW_MS + 1),
	];
	assert.equal(recentQuestions([...own, ...noise], "u", at), ASK_LIMIT);
	assert.ok(recentQuestions([...own, ...noise], "u", at) <= ASK_LIMIT);
	assert.ok(recentQuestions([...own, msg("u", 9)], "u", at) > ASK_LIMIT);
	const busy = fakes({
		thread: async () =>
			Array.from({ length: ASK_LIMIT + 1 }, (_, i) => ({
				seq: i + 1,
				senderId: "u1",
				time: ago(0),
				content: "q",
			})),
	});
	assert.equal(await askMoosa("u1", "Why?", busy.deps, at), ASK_BUSY);
	assert.equal(busy.calls.asked.length, 0);
});

test("every outcome carries its reason", async () => {
	const reasonOf = async (over: Partial<AskDeps>, q = "Why?") => {
		const f = fakes(over);
		await askMoosa("u1", q, f.deps, at);
		return sent(f.calls).reason;
	};
	assert.equal(await reasonOf({}), "answered");
	assert.equal(await reasonOf({ aiOn: async () => false }), "ai_off");
	assert.equal(await reasonOf({}, "a".repeat(301)), "too_long");
	assert.equal(await reasonOf({ decide: topic("advice") }), "advice");
	assert.equal(await reasonOf({ decide: topic("other") }), "off_topic");
	assert.equal(await reasonOf({ ask: async () => null }), "unavailable");
	assert.equal(
		await reasonOf({
			ask: async () => ({
				kind: "answer",
				body: "You spent 9 999 Ft.",
				lookup: NO_LOOKUP,
				action: NO_ACTION,
			}),
		}),
		"blocked",
	);
	assert.equal(
		await reasonOf({
			loadPack: async () => {
				throw new Error("db down");
			},
		}),
		"unavailable",
	);
});

test("a made-up claim is told what the data shows, not that it is off topic", async () => {
	const f = fakes({
		ask: async () => ({
			kind: "unsupported_claim",
			body: "x",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.equal(
		await askMoosa("u1", "i spent 1000000 on sides today", f.deps, at),
		ASK_NOT_IN_DATA,
	);
	assert.equal(sent(f.calls).reason, "not_in_data");
	const echo = fakes({
		ask: async () => ({
			kind: "answer",
			body: "You spent 1000000 on sides.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	// #224 D9: refused twice, the answer comes from the report, never the echo.
	const echoed = await askMoosa(
		"u1",
		"i spent 1000000 on sides today",
		echo.deps,
		at,
	);
	assert.ok(!echoed?.includes("1000000"));
	const earlier = fakes({
		thread: async () => [
			mine(1, 60_000, "i spent 1000000 on sides today"),
			mine(2, 0, "so?"),
		],
		ask: async () => ({
			kind: "answer",
			body: "That 1000000 was a lot.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	const followUp = await askMoosa("u1", "so?", earlier.deps, at, 2);
	assert.ok(!followUp?.includes("1000000"));
});

test("today gets a set reply with what was spent so far", async () => {
	const f = fakes({
		ask: async () => ({
			kind: "today_pending",
			body: "x",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	const body = await askMoosa("u1", "why was i in the red today", f.deps, at);
	assert.equal(
		body,
		"Today isn't scored yet; that happens once the day is over. So far you've spent 2 300 Ft today.",
	);
	assert.equal(sent(f.calls).reason, "today_pending");
	assert.equal(
		todayPending({
			...pack,
			now: { ...pack.now, spentToday: { amount: "0.00", currency: "HUF" } },
		} as never),
		"Today isn't scored yet; that happens once the day is over.",
	);
});

test("no data never asks the user to hand something over", async () => {
	const asks = fakes({
		ask: async () => ({
			kind: "no_data",
			body: "Could you share yesterday's review?",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.equal(await askMoosa("u1", "Why?", asks.deps, at), ASK_NO_DATA);
	assert.equal(sent(asks.calls).reason, "no_data");
	const plain = fakes({
		ask: async () => ({
			kind: "no_data",
			body: "I can't see your rent, only everyday purchases.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.match(
		(await askMoosa("u1", "Rent?", plain.deps, at)) ?? "",
		/can't see your rent/,
	);
});

test("suggestions come from what the data holds", () => {
	assert.deepEqual(suggestionsFor(pack), [
		"Why did yesterday score the way it did?",
		"How much room do I have left for food delivery?",
		"How did this week go?",
	]);
	assert.deepEqual(suggestionsFor(buildPack(now, null, [], [])), [
		"How much have I spent today?",
	]);
	assert.deepEqual(
		suggestionsFor(
			buildPack({ ...now, spentToday: null } as NowContext, null, [], []),
		),
		[],
	);
});

test("the limit suggestion reads the subject as words and respects the length cap", () => {
	const withSubject = (subject: string) =>
		buildPack(
			now,
			{
				...review,
				goalCheckIns: [{ ...(review.goalCheckIns[0] as object), subject }],
			} as unknown as DailyReview,
			[],
			[],
		);
	assert.ok(
		suggestionsFor(withSubject("fast_food")).includes(
			"How much room do I have left for fast food?",
		),
	);
	assert.ok(
		!suggestionsFor(withSubject("a".repeat(MOOSA_QUESTION_MAX))).some((q) =>
			q.startsWith("How much room"),
		),
	);
});

test("a refusal offers questions that work, an answer does not", async () => {
	const off = fakes({ decide: topic("other") });
	await askMoosa("u1", "Tell me a joke", off.deps, at);
	assert.deepEqual(sent(off.calls).suggestions, suggestionsFor(pack));
	const fine = fakes();
	await askMoosa("u1", "Why?", fine.deps, at);
	assert.ok(!("suggestions" in JSON.parse(fine.calls.sent[0])));
	const gate = fakes({ aiOn: async () => false });
	await askMoosa("u1", "Why?", gate.deps, at);
	assert.ok(!("suggestions" in JSON.parse(gate.calls.sent[0])));
});

test("a refusal with no chips leaves the suggestions key out", async () => {
	const bare = buildPack(
		{ ...now, spentToday: null } as NowContext,
		null,
		[],
		[],
	);
	const off = fakes({
		decide: topic("other"),
		loadPack: async () => ({ pack: bare, refs: NO_REFS }),
	});
	await askMoosa("u1", "Tell me a joke", off.deps, at);
	assert.ok(!("suggestions" in JSON.parse(off.calls.sent[0])));
});

test("history can be built with another room's turn mapper", () => {
	const turns = recentHistory(
		[mine(1, 2000, "skip me"), mine(2, 1000, "keep me")],
		"u1",
		at,
		undefined,
		(m) =>
			m.content === "skip me" ? null : { from: "moosa", text: m.content },
	);
	assert.deepEqual(turns, [{ from: "moosa", text: "keep me" }]);
});

test("the pack gives today's dates, recent purchases and goal refs in id order", () => {
	const money = (amount: string) => ({ amount, currency: "HUF" as const });
	const first = {
		id: "g1",
		type: "limit",
		originalWords: "Delivery less",
		subject: "delivery",
		cap: money("10000.00"),
		period: "week",
	} as unknown as Goal;
	const second = {
		id: "g2",
		type: "save_toward",
		originalWords: "New phone",
		target: money("200000.00"),
		by: "2027-06-21",
	} as unknown as Goal;
	const recent = [
		{
			ref: "p1",
			day: "yesterday",
			time: "23:20",
			merchant: "Wolt",
			category: "food delivery",
			amount: "4890.00",
			currency: "HUF",
			said: null,
		},
	];
	const shaped = buildPack(now, review, week, [], [second, first], {
		at: new Date("2026-12-06T10:00:00+01:00"),
		recent,
		patterns: [],
	});
	assert.deepEqual(shaped.today, {
		date: "2026-12-06",
		weekday: "Sunday",
		weekAgo: "2026-11-29",
		monthAgo: "2026-11-06",
		thisMonthFrom: "2026-12-01",
		lastMonthFrom: "2026-11-01",
		lastMonthTo: "2026-11-30",
	});
	assert.deepEqual(shaped.recent, recent);
	assert.deepEqual(
		shaped.goals.map((g) => [g.ref, g.title]),
		[
			["g1", "Delivery less"],
			["g2", "New phone"],
		],
	);
	const bare = buildPack(now, review, week, []);
	assert.deepEqual(bare.recent, []);
	assert.deepEqual(bare.patterns, []);
});

test("#229: a repeating goal in the pack gives its current due day and its end", () => {
	const car = {
		id: "g1",
		type: "save_toward",
		originalWords: "Car fund",
		target: { amount: "15000.00", currency: "HUF" },
		by: "2026-11-10",
		every: "week",
		until: "2027-06-30",
	} as unknown as Goal;
	const shaped = buildPack(now, null, [], [], [car], {
		at: new Date("2026-12-06T10:00:00+01:00"),
	});
	assert.deepEqual(shaped.goals[0], {
		ref: "g1",
		title: "Car fund",
		type: "save_toward",
		target: "15000.00",
		currency: "HUF",
		by: "2026-12-08",
		every: "week",
		until: "2027-06-30",
	});
});

const WOLT_ID = "11111111-1111-4111-8111-111111111111";
const withWolt = (): Awaited<ReturnType<AskDeps["loadPack"]>> => ({
	pack: {
		...pack,
		recent: [
			{
				ref: "p2",
				day: "yesterday",
				time: "19:00",
				merchant: "Wolt",
				category: "food delivery",
				amount: "4890.00",
				currency: "HUF",
			},
		],
	},
	refs: {
		...NO_REFS,
		purchases: new Map([
			["p2", { id: WOLT_ID, title: "Wolt \u00b7 4 890 Ft \u00b7 yesterday" }],
		]),
	},
});
const actReply = (over: Partial<AskReply["action"]>) => ({
	kind: "act" as const,
	body: "Got it, saved.",
	lookup: NO_LOOKUP,
	action: { ...NO_ACTION, ...over },
});

test("an action is delivered as a card that names the question", async () => {
	const f = fakes({
		loadPack: async () => withWolt(),
		ask: async () =>
			actReply({ type: "purchase_context", ref: "p2", contextKind: "planned" }),
	});
	const out = await askMoosa(
		"u1",
		"yesterday's Wolt was planned",
		f.deps,
		at,
		41,
	);
	assert.equal(out, "Save this?");
	assert.equal(f.calls.sent.length, 1);
	const card = moosaProposalSchema.parse(JSON.parse(f.calls.sent[0] ?? ""));
	assert.equal(card.asked, 41);
	assert.equal(card.title, "Wolt \u00b7 4 890 Ft \u00b7 yesterday");
});

const NO_CHANGE = {
	what: "payment" as const,
	ref: null,
	category: null,
	group: null,
	mine: null,
	amount: null,
	date: null,
	merchant: null,
	feel: null,
	tags: null,
};

test("a change goes to the change step and comes back as its cards", async () => {
	const changeInputs: Record<string, unknown>[] = [];
	const f = fakes({
		loadPack: async () => withWolt(),
		ask: async () => actReply({ type: "change" }),
		change: async (input) => {
			changeInputs.push(input);
			return {
				changes: [
					{ ...NO_CHANGE, what: "payment", ref: "p2", category: "gift" },
				],
				followUp: null,
			};
		},
	});
	const out = await answerFor("u1", "yesterday's Wolt was a gift", f.deps, at);
	assert.equal(out.cards?.length, 1);
	assert.equal(out.cards?.[0]?.detail, "Food delivery → Gift");
	assert.deepEqual(Object.keys(changeInputs[0] ?? {}).sort(), [
		"categories",
		"groups",
		"history",
		"purchases",
		"question",
		"today",
	]);
	const down = await answerFor(
		"u1",
		"yesterday's Wolt was a gift",
		fakes({
			loadPack: async () => withWolt(),
			ask: async () => actReply({ type: "change" }),
			change: async () => null,
		}).deps,
		at,
	);
	assert.equal(down.body, ASK_FALLBACK);
	assert.equal(down.reason, "unavailable");
});

test("a reply to Moosa's money-in question goes straight to the change step", async () => {
	let asked = false;
	let words: unknown;
	const f = fakes({
		thread: async () => [
			mine(3, 60_000, "That 50 000 was my salary"),
			{
				seq: 4,
				senderId: "moosa",
				time: ago(50_000),
				content: JSON.stringify({
					type: "answer",
					body: "Which one: 50 000 Ft on 1 Dec or 50 000 Ft on 3 Nov?",
					reason: "clarify",
				}),
			},
		],
		ask: async () => {
			asked = true;
			return null;
		},
		change: async (input) => {
			words = input.question;
			return { changes: [], followUp: null };
		},
	});
	const out = await answerFor("u1", "the one on 3 Nov", f.deps, at, 5);
	assert.equal(asked, false);
	assert.equal(words, "That 50 000 was my salary the one on 3 Nov");
	assert.equal(out.reason, "clarify");
});

test("a reply to Moosa's own question skips the topic check", async () => {
	const clarify = {
		seq: 4,
		senderId: "moosa",
		time: ago(50_000),
		content: JSON.stringify({
			type: "answer",
			body: "Which purchase do you mean?",
			reason: "clarify",
		}),
	};
	const f = fakes({
		thread: async () => [mine(3, 60_000, "that was planned"), clarify],
		decide: (async () => {
			throw new Error("decide must not run");
		}) as unknown as AskDeps["decide"],
	});
	await askMoosa("u1", "the Wolt one", f.deps, at, 5);
	assert.equal(f.calls.asked.length, 1);
});

test("the topic check sees only the user's earlier words", async () => {
	let earlier: unknown;
	const f = fakes({
		thread: async () => [
			mine(1, 60_000, "that was planned"),
			moosa(2, 50_000, "Which purchase do you mean? Lidl today."),
		],
		decide: (async (a: { state: { earlier: string[] } }) => {
			earlier = a.state.earlier;
			return {
				topic: {
					type: "choice",
					choice: "own",
					confidence: 0.9,
					probabilities: {},
				},
			};
		}) as unknown as AskDeps["decide"],
	});
	await askMoosa("u1", "ok", f.deps, at, 3);
	assert.deepEqual(earlier, ["that was planned"]);
});

test("a tap is not a question", () => {
	const taps = Array.from({ length: 9 }, (_, i) => ({
		senderId: "u1",
		time: ago(i),
		content: '{"type":"confirm","seq":4}',
	}));
	assert.equal(recentQuestions(taps, "u1", at), 0);
	const thread = [
		mine(1, 60_000, "yesterday's Wolt was planned"),
		{
			seq: 2,
			senderId: "moosa",
			time: ago(50_000),
			content: JSON.stringify({
				type: "proposal",
				asked: 1,
				body: "Save this?",
				title: "Wolt \u00b7 4 890 Ft \u00b7 yesterday",
				detail: "Planned it",
				confirm: "Save it",
				action: {
					type: "purchase_context",
					transactionId: WOLT_ID,
					kind: "planned",
					note: null,
				},
			}),
		},
		mine(3, 40_000, '{"type":"confirm","seq":2}'),
		{
			seq: 4,
			senderId: "moosa",
			time: ago(30_000),
			content: JSON.stringify({
				type: "result",
				seq: 2,
				ok: true,
				body: "Saved.",
				action: "purchase_context",
			}),
		},
	];
	assert.deepEqual(recentHistory(thread, "u1", at), [
		{ from: "user", text: "yesterday's Wolt was planned" },
		{
			from: "moosa",
			text: "Save this? Wolt \u00b7 4 890 Ft \u00b7 yesterday (Planned it)",
		},
		{ from: "moosa", text: "Saved." },
	]);
});

test("do and undo taps, money-in details and the money-in question stay out of the history", () => {
	const doTap = JSON.stringify({
		type: "do",
		action: { type: "budget_set", amount: 300000, currency: "HUF" },
	});
	const undoTap = JSON.stringify({ type: "undo", seq: 2 });
	const thread = [
		mine(1, 60_000, "split Saturday's dinner"),
		{
			seq: 2,
			senderId: "moosa",
			time: ago(55_000),
			content: JSON.stringify({
				type: "proposal",
				asked: 1,
				body: "Count only your part?",
				title: "Wolt \u00b7 4 671 Ft \u00b7 Saturday",
				detail:
					"Counts as 2 336 Ft. 2 335 Ft from a friend on Saturday is paid back, not income",
				confirm: "Split",
				action: {
					type: "split",
					transactionId: WOLT_ID,
					moneyInId: "22222222-2222-4222-8222-222222222222",
					amount: null,
				},
			}),
		},
		mine(3, 50_000, doTap),
		mine(4, 45_000, undoTap),
		moosa(5, 40_000, "Which one: 50 000 Ft on 3 Nov or 50 000 Ft on 1 Dec?"),
	];
	const history = recentHistory(thread, "u1", at);
	assert.deepEqual(history, [
		{ from: "user", text: "split Saturday's dinner" },
		{
			from: "moosa",
			text: "Count only your part? Wolt \u00b7 4 671 Ft \u00b7 Saturday",
		},
	]);
	const text = JSON.stringify(history);
	assert.ok(!text.includes("2 335"));
	assert.ok(!text.includes("budget_set"));
	assert.ok(!text.includes("undo"));
	const taps = Array.from({ length: 9 }, (_, i) => mine(i, i * 1000, doTap));
	assert.equal(
		recentQuestions(
			[...taps, mine(10, 0, "what did I spend today?")],
			"u1",
			at,
		),
		1,
	);
});

test("with the AI switch off nothing is loaded", async () => {
	const boom = async () => {
		throw new Error("must not run");
	};
	const f = fakes({ aiOn: async () => false, loadPack: boom, ask: boom });
	assert.equal(await askMoosa("u1", "Why?", f.deps, at), ASK_AI_OFF);
});

const octoberRow = (id: string, amount: string, day: string) => ({
	id,
	amount,
	currency: "HUF",
	shop: "Wolt",
	category: "delivery",
	occurredAt: new Date(`${day}T18:00:00Z`),
	dateOnly: false,
	fixedCost: false,
});
const octoberData = {
	rows: [
		octoberRow("o1", "40000.00", "2026-10-10"),
		octoberRow("o2", "21240.00", "2026-10-20"),
	],
	firstDay: "2026-10-01",
	days: new Map(),
	specialDays: [],
};

const lookupReply = (): AskReply => ({
	kind: "lookup",
	body: "x",
	lookup: { ...NO_LOOKUP, what: "purchases" },
	action: NO_ACTION,
});

test("a lookup is run and the model answers from what was found", async () => {
	const replies: AskReply[] = [
		lookupReply(),
		{
			kind: "answer",
			body: "2 orders, 61 240 Ft in all.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		},
	];
	const f = fakes({ reportData: async () => octoberData });
	f.deps.ask = async (input) => {
		f.calls.asked.push(input);
		return replies.shift() ?? null;
	};
	await askMoosa("u1", "what did I spend in October?", f.deps, at);
	assert.equal(sent(f.calls).body, "2 orders, 61 240 Ft in all.");
	assert.equal(f.calls.asked[1].lookupDone, true);
	const found = f.calls.asked[1].found as { count: number; spent: string };
	assert.equal(found.count, 2);
	assert.equal(found.spent, "61 240 Ft");
});

test("a second lookup is answered from the report in code (#224)", async () => {
	const f = fakes({ reportData: async () => octoberData });
	f.deps.ask = async (input) => {
		f.calls.asked.push(input);
		return lookupReply();
	};
	await askMoosa("u1", "what did I spend in October?", f.deps, at);
	assert.equal(sent(f.calls).reason, "answered");
	assert.match(sent(f.calls).body, /^From 1–31 October you spent 61 240 Ft/);
	assert.equal(f.calls.asked.length, 2);
	const none = fakes();
	none.deps.ask = async () => lookupReply();
	await askMoosa("u1", "what's the weather like", none.deps, at);
	assert.equal(sent(none.calls).body, ASK_NO_DATA);
});

test("a number that is in neither the pack nor what was found is blocked", async () => {
	const replies: AskReply[] = [
		lookupReply(),
		{
			kind: "answer",
			body: "99 999 Ft in all.",
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		},
	];
	const f = fakes({ reportData: async () => octoberData });
	f.deps.ask = async () => replies.shift() ?? null;
	await askMoosa("u1", "what did I spend in October?", f.deps, at);
	// #224 D9: blocked, retried, then answered from the report in code.
	assert.ok(!sent(f.calls).body.includes("99 999"));
	assert.match(sent(f.calls).body, /61 240 Ft/);
	const off = fakes();
	off.deps.ask = async () => ({
		kind: "answer",
		body: "99 999 Ft in all.",
		lookup: NO_LOOKUP,
		action: NO_ACTION,
	});
	await askMoosa("u1", "tell me a story", off.deps, at);
	assert.equal(sent(off.calls).reason, "blocked");
	assert.equal(sent(off.calls).body, ASK_FALLBACK);
});

test("a card after the question ends the clarify reply", async () => {
	const decided: number[] = [];
	const f = fakes({
		thread: async () => [
			mine(3, 90_000, "that was planned"),
			{
				seq: 4,
				senderId: "moosa",
				time: ago(80_000),
				content: JSON.stringify({
					type: "answer",
					body: "Which purchase do you mean?",
					reason: "clarify",
				}),
			},
			{
				seq: 5,
				senderId: "moosa",
				time: ago(50_000),
				content: JSON.stringify({
					type: "result",
					seq: 4,
					ok: true,
					body: "Saved.",
					action: "purchase_context",
				}),
			},
		],
		decide: (async () => {
			decided.push(1);
			return {
				topic: {
					type: "choice",
					choice: "own",
					confidence: 0.9,
					probabilities: {},
				},
			};
		}) as unknown as AskDeps["decide"],
	});
	await askMoosa("u1", "and the Lidl one?", f.deps, at, 6);
	assert.equal(decided.length, 1);
});

const lookupAsk = (over: Partial<AskReply["lookup"]> = {}) => ({
	kind: "lookup" as const,
	body: "",
	lookup: {
		...NO_LOOKUP,
		what: "purchases" as const,
		category: "delivery",
		...over,
	},
	action: NO_ACTION,
});
const answerReply = (body: string) => ({
	kind: "answer" as const,
	body,
	lookup: NO_LOOKUP,
	action: NO_ACTION,
});

test("the words fix the lookup dates, even when the model sent none or wrong ones", async () => {
	for (const sentDates of [
		{ from: null, to: null },
		{ from: "2026-01-01", to: "2026-01-31" },
	]) {
		// #224: a purchases lookup is answered with a report for that period.
		const seen: Record<string, unknown>[] = [];
		let calls = 0;
		const f = fakes({
			ask: async (input) => {
				if (input.found) seen.push(input.found as Record<string, unknown>);
				return ++calls === 1
					? lookupAsk(sentDates)
					: answerReply("Delivery was quiet.");
			},
		});
		await askMoosa(
			"u1",
			"what did I spend on delivery last month?",
			f.deps,
			at,
		);
		assert.equal(seen.length, 1);
		assert.equal(seen[0]?.from, "2026-11-01");
		assert.equal(seen[0]?.to, "2026-11-30");
	}
});

test("a lookup whose words name no range keeps the model's dates", async () => {
	const seen: Record<string, unknown>[] = [];
	let calls = 0;
	const f = fakes({
		ask: async (input) => {
			if (input.found) seen.push(input.found as Record<string, unknown>);
			return ++calls === 1
				? lookupAsk({ from: "2026-11-10", to: "2026-11-12" })
				: answerReply("Delivery was quiet.");
		},
	});
	await askMoosa("u1", "how much on delivery on the 10th", f.deps, at);
	assert.equal(seen[0]?.from, "2026-11-10");
	assert.equal(seen[0]?.to, "2026-11-12");
});

const goalClarify = (body: string, reason = "clarify") => ({
	seq: 4,
	senderId: "moosa",
	time: ago(50_000),
	content: JSON.stringify({ type: "answer", body, reason }),
});
const noData = {
	kind: "no_data" as const,
	body: "",
	lookup: NO_LOOKUP,
	action: NO_ACTION,
};
const juneGoal = {
	type: "save_toward",
	originalWords: "x",
	target: { amount: "100000", currency: "HUF" },
	by: "2027-06-30",
} as const;

test("a reply to a goal follow-up goes to the goal drafter, not the no-data line", async () => {
	let drafted = 0;
	const f = fakes({
		thread: async () => [
			mine(3, 60_000, "I want to save 100k"),
			goalClarify("By when would you like to save 100 000 Ft?"),
		],
		ask: async () => noData,
		draft: async () => {
			drafted++;
			return { goals: [juneGoal] };
		},
	});
	const out = await answerFor("u1", "by the end of June", f.deps, at, 5);
	assert.equal(drafted, 1);
	assert.notEqual(out.body, ASK_NO_DATA);
	assert.ok(out.cards?.length);
});

test("the goal drafter also runs when the model is down after a goal follow-up", async () => {
	let drafted = 0;
	const f = fakes({
		thread: async () => [
			goalClarify("By when would you like to save 100 000 Ft?"),
		],
		ask: async () => null,
		draft: async () => {
			drafted++;
			return { goals: [juneGoal] };
		},
	});
	await answerFor("u1", "by the end of June", f.deps, at, 5);
	assert.equal(drafted, 1);
});

test("after a clarify that is not about a goal, no_data stays the no-data line", async () => {
	for (const body of [
		"Which purchase do you mean? The latest is Wolt.",
		ASK_WHICH_KIND,
	]) {
		let drafted = 0;
		const f = fakes({
			thread: async () => [goalClarify(body)],
			ask: async () => noData,
			draft: async () => {
				drafted++;
				return { goals: [juneGoal] };
			},
		});
		const out = await answerFor("u1", "by the end of June", f.deps, at, 5);
		assert.equal(drafted, 0);
		assert.equal(out.body, ASK_NO_DATA);
	}
});

test("guardAnswer: numbers inside ISO dates in the facts are no licence, clock times are", () => {
	const facts = { today: "2026-12-05", recent: [{ time: "21:40" }] };
	assert.ok(!guardAnswer("That was in 2026.", facts));
	assert.ok(!guardAnswer("That was on the 12th.", facts));
	assert.ok(guardAnswer("It was at 21:40.", facts));
});

test("shortAmounts reads k, m and e as plain numbers", () => {
	assert.deepEqual(shortAmounts("save 100k by june"), ["100000"]);
	assert.deepEqual(shortAmounts("1.5m"), ["1500000"]);
	assert.deepEqual(shortAmounts("20e"), ["20000"]);
	assert.deepEqual(shortAmounts("nothing here"), []);
});

test("a goal follow-up may write the amount in full when the question said 100k", async () => {
	const f = fakes({
		ask: async () => goalAct(),
		draft: async () => ({
			followUp: "By when would you like to save 100 000 Ft?",
		}),
	});
	const out = await answerFor("u1", "save 100k by june", f.deps, at);
	assert.equal(out.by, "mistral");
	assert.equal(out.body, "By when would you like to save 100 000 Ft?");
	assert.ok(guardAnswer("Save 100 000 Ft.", { question: "save 100k" }));
});

test("calendar switch off: no calendar facts in the pack", () => {
	const off = buildPack(now, null, [], [], [], {
		at: new Date(now.at),
		recent: [],
		patterns: [],
		calendar: false,
	});
	for (const key of [
		"hoursBookedToday",
		"deadlineSoon",
		"longDay",
		"usuallyNow",
		"usuallyNowEvidence",
	])
		assert.equal(key in off.now, false, key);
	assert.equal(off.now.weekday, now.context.weekday);
	assert.equal("longDay" in buildPack(now, null, [], []).now, true);
});

const viewingAt = (over: Record<string, unknown> = {}) =>
	askEnvelope("was this planned?", {
		screen: "purchase",
		label: "Wolt \u00b7 9 999 Ft",
		...over,
	});

test("an ask envelope reaches the model as its text, and history never shows JSON", async () => {
	const env = viewingAt();
	const thread = [
		mine(
			3,
			60_000,
			askEnvelope("why so much?", { screen: "today", label: "Today" }),
		),
		moosa(4, 30_000, "Delivery went over."),
	];
	assert.deepEqual(recentHistory(thread, "u1", at), [
		{ from: "user", text: "why so much?" },
		{ from: "moosa", text: "Delivery went over." },
	]);
	const { calls, deps } = fakes({ thread: async () => thread });
	await askMoosa("u1", env, deps, at, 5);
	assert.equal(calls.asked[0].question, "was this planned?");
	assert.deepEqual(calls.asked[0].viewing, {
		screen: "purchase",
		label: "Wolt \u00b7 9 999 Ft",
	});
	assert.equal(recentQuestions([mine(1, 0, env)], "u1", at), 1);
});

test("the length gate reads the text, not the envelope", async () => {
	const { deps } = fakes();
	const short = askEnvelope(`why${"?".repeat(250)}`, {
		screen: "week",
		label: "x".repeat(80),
		date: "2026-11-30",
	});
	assert.ok(short.length > MOOSA_QUESTION_MAX);
	assert.match((await askMoosa("u1", short, deps, at)) ?? "", /4 890/);
	const long = askEnvelope("a".repeat(MOOSA_QUESTION_MAX + 1), {
		screen: "today",
		label: "Today",
	});
	assert.equal(await askMoosa("u1", long, fakes().deps, at), ASK_TOO_LONG);
});

test("a viewed purchase in recent keeps its ref and the date passes through", async () => {
	let looked = 0;
	const { calls, deps } = fakes({
		loadPack: async () => withWolt(),
		findPurchase: async () => {
			looked++;
			return null;
		},
	});
	await askMoosa(
		"u1",
		viewingAt({ transactionId: WOLT_ID, date: "2026-12-04" }),
		deps,
		at,
	);
	assert.equal(looked, 0);
	assert.deepEqual(calls.asked[0].viewing, {
		screen: "purchase",
		label: "Wolt \u00b7 9 999 Ft",
		purchase: "p2",
		date: "2026-12-04",
	});
});

const OTHER_ID = "22222222-2222-4222-8222-222222222222";

test("a transaction that isn't the user's is ignored", async () => {
	const asked: [string, string][] = [];
	const { calls, deps } = fakes({
		loadPack: async () => withWolt(),
		findPurchase: async (u, id) => {
			asked.push([u, id]);
			return null;
		},
	});
	await askMoosa("u1", viewingAt({ transactionId: OTHER_ID }), deps, at);
	assert.deepEqual(asked, [["u1", OTHER_ID]]);
	assert.deepEqual(calls.asked[0].viewing, {
		screen: "purchase",
		label: "Wolt \u00b7 9 999 Ft",
	});
	assert.equal((calls.asked[0].recent as unknown[]).length, 1);
});

const older: ViewedRow = {
	id: OTHER_ID,
	amount: "12500.00",
	currency: "HUF",
	merchantRaw: "IKEA BUDAORS",
	merchantName: "IKEA",
	category: "home",
	occurredAt: new Date("2026-11-20T15:30:00.000Z"),
	fixedCost: false,
	dateOnly: false,
	source: "bank",
	said: null,
} as unknown as ViewedRow;

test("a viewed purchase outside recent is loaded from the user's rows and can be acted on", async () => {
	const { calls, deps } = fakes({
		loadPack: async () => withWolt(),
		findPurchase: async () => ({
			...older,
			occurredAt: new Date("2026-12-03T15:30:00.000Z"),
		}),
		ask: async (input) => {
			calls.asked.push(input);
			return actReply({
				type: "purchase_context",
				ref: "v2",
				contextKind: "planned",
			});
		},
	});
	const out = await askMoosa(
		"u1",
		viewingAt({ transactionId: OTHER_ID }),
		deps,
		at,
		9,
	);
	const input = calls.asked[0];
	assert.equal((input.viewing as { purchase?: string }).purchase, "v2");
	const added = (input.recent as { ref: string; amount: string }[]).at(-1);
	assert.deepEqual([added?.ref, added?.amount], ["v2", "12500.00"]);
	assert.equal(out, "Save this?");
	const card = moosaProposalSchema.parse(JSON.parse(calls.sent[0] ?? ""));
	assert.equal(card.action.type, "purchase_context");
	assert.equal(
		card.action.type === "purchase_context" && card.action.transactionId,
		OTHER_ID,
	);
});

test("an older viewed purchase is settled, and its amount is a fact but the label's is not", async () => {
	const { deps } = fakes({
		loadPack: async () => withWolt(),
		findPurchase: async () => older,
		ask: async () =>
			actReply({ type: "purchase_context", ref: "v2", contextKind: "planned" }),
	});
	assert.notEqual(
		await askMoosa("u1", viewingAt({ transactionId: OTHER_ID }), deps, at),
		"Save this?",
	);
	const say = (body: string) =>
		fakes({
			loadPack: async () => withWolt(),
			findPurchase: async () => older,
			ask: async () => ({
				kind: "answer" as const,
				body,
				lookup: NO_LOOKUP,
				action: NO_ACTION,
			}),
		}).deps;
	assert.equal(
		await askMoosa(
			"u1",
			viewingAt({ transactionId: OTHER_ID }),
			say("IKEA was 12 500 Ft."),
			at,
		),
		"IKEA was 12 500 Ft.",
	);
	assert.equal(
		await askMoosa("u1", viewingAt(), say("Wolt was 9 999 Ft."), at),
		ASK_FALLBACK,
	);
});

test("told words reach the model, a told lookup is run and answered", async () => {
	const line = {
		ref: "w1",
		words: "my half of the skiing trip",
		about: "payments to a friend (3, 72 000 Ft)",
	};
	const withTold = buildPack(now, review, week, [], [], {
		at,
		recent: [],
		patterns: [],
		told: [line],
	});
	assert.deepEqual(withTold.told, [line]);
	const replies: AskReply[] = [
		{
			kind: "lookup",
			body: "",
			lookup: { ...NO_LOOKUP, what: "told", told: ["w1"] },
			action: NO_ACTION,
		},
		answerReply("You spent 72 000 Ft on the ski trip."),
	];
	const f = fakes({
		loadPack: async () => ({ pack: withTold, refs: NO_REFS }),
		lookup: async () => ({ what: "told", count: 3, total: "72000.00" }),
	});
	f.deps.ask = async (input) => {
		f.calls.asked.push(input);
		return replies.shift() ?? null;
	};
	const out = await answerFor(
		"u1",
		"How much were my skiing expenses?",
		f.deps,
		at,
	);
	assert.equal(out.body, "You spent 72 000 Ft on the ski trip.");
	assert.equal(out.reason, "answered");
	assert.deepEqual(f.calls.asked[0].told, [line]);
});

test("a told question runs the told lookup even when the model picks purchases", async () => {
	const line = {
		ref: "w1",
		words: "my half of the skiing trip",
		about: "payments to a friend (3, 55 000 Ft)",
	};
	const pack = buildPack(now, review, week, [], [], {
		at,
		recent: [],
		patterns: [],
		told: [line],
	});
	const refs = {
		...NO_REFS,
		told: new Map([
			[
				"w1",
				{
					words: line.words,
					purchases: ["a", "b", "c"],
					moneyIn: [] as string[],
				},
			],
		]),
	};
	const replies: AskReply[] = [
		{
			kind: "lookup",
			body: "",
			lookup: {
				...NO_LOOKUP,
				what: "purchases",
				from: "2026-10-05",
				to: "2026-12-05",
			},
			action: NO_ACTION,
		},
		answerReply("You spent 55 000 Ft on the ski trip."),
	];
	const asked: string[][] = [];
	const f = fakes({
		loadPack: async () => ({ pack, refs }),
		lookup: (userId, lookup, when, r) =>
			runLookup(userId, lookup, when, r, {
				byIds: async (_u, ids) => {
					asked.push(ids);
					return [];
				},
				moneyIn: async () => [],
			}),
	});
	f.deps.ask = async (input) => {
		f.calls.asked.push(input);
		return replies.shift() ?? null;
	};
	const out = await answerFor(
		"u1",
		"How much were my skiing expenses in the past couple of months?",
		f.deps,
		at,
	);
	assert.deepEqual(asked, [["a", "b", "c"]]);
	assert.equal((f.calls.asked[1].found as { what: string }).what, "told");
	assert.equal(out.body, "You spent 55 000 Ft on the ski trip.");
});

test("no payee name reaches the model input", async () => {
	const [masked] = maskPeople(
		[
			{
				source: "bank",
				category: null,
				merchantName: "Kovács Anna",
				merchantRaw: "Kovács Anna",
			},
		],
		new Map([["kovacsanna", "my half of the skiing trip"]]),
	);
	const labelled = buildPack(now, review, week, [], [], {
		at,
		recent: [
			{
				ref: "p1",
				day: "today",
				time: null,
				merchant: masked?.merchantName ?? null,
				category: null,
				amount: "24000.00",
				currency: "HUF",
			},
		],
		patterns: [],
		told: [
			{
				ref: "w1",
				words: "my half of the skiing trip",
				about: "payments to a friend (1, 24 000 Ft)",
			},
		],
	});
	const f = fakes({
		loadPack: async () => ({ pack: labelled, refs: NO_REFS }),
	});
	await askMoosa("u1", "How much were my skiing expenses?", f.deps, at);
	const input = JSON.stringify(f.calls.asked[0]);
	assert.ok(!/Kovács|Anna/.test(input));
	assert.match(input, /my half of the skiing trip/);
});

test("a no_data body that asks a question passes through", async () => {
	const body =
		"I can see your transport total, not the trip. Which payments were for it?";
	const f = fakes({
		ask: async () => ({
			kind: "no_data",
			body,
			lookup: NO_LOOKUP,
			action: NO_ACTION,
		}),
	});
	assert.equal(await askMoosa("u1", "What about the trip?", f.deps, at), body);
});

test("your days reach the pack only with the calendar switch on (#239)", () => {
	const days = {
		weekdays: [
			{
				weekday: "Tuesday",
				days: 6,
				bookedHours: 8,
				spent: "6200",
				currency: "HUF",
				bookedPast6pm: 5,
			},
		],
		comparisons: ["On free days you spend 1.5× as much as on busy days."],
	};
	const more = { at: new Date(now.at), recent: [], patterns: [], days };
	assert.deepEqual(buildPack(now, null, [], [], [], more).days, days);
	assert.equal(
		"days" in buildPack(now, null, [], [], [], { ...more, calendar: false }),
		false,
	);
	assert.equal(
		"days" in buildPack(now, null, [], [], [], { ...more, days: null }),
		false,
	);
});
