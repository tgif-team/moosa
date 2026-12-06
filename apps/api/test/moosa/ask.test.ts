import assert from "node:assert/strict";
import { test } from "node:test";
import {
	askEnvelope,
	type DailyReview,
	type Goal,
	MOOSA_QUESTION_MAX,
	type MoosaCard,
	moosaAnswerSchema,
	moosaProposalSchema,
} from "@moosa/shared";
import { z } from "zod";
import type { chatWithTools } from "../../src/lib/llm";
import { maskPeople } from "../../src/lib/money/store";
import {
	ASK_AI_OFF,
	ASK_BUSY,
	ASK_ERROR,
	ASK_LIMIT,
	ASK_TOO_LONG,
	ASK_WINDOW_MS,
	type AskDeps,
	askMoosa,
	buildPack,
	guardAnswer,
	HISTORY_GAP_MS,
	HISTORY_MAX_CHARS,
	HISTORY_MAX_TURNS,
	inLang,
	NO_REFS,
	recentHistory,
	recentQuestions,
	shortAmounts,
	type ViewedRow,
} from "../../src/lib/moosa/ask";
import type { NowContext } from "../../src/lib/moosa/now";
import type { AnyTool, ToolCtx } from "../../src/lib/moosa/tools/types";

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

type Opts = Parameters<typeof chatWithTools>[0];
type Round = Awaited<ReturnType<typeof chatWithTools>>;

let n = 0;
const call = (name: string, args: unknown = {}) => ({
	id: `call${++n}`,
	name,
	arguments: JSON.stringify(args),
});
const round = (...toolCalls: Round["toolCalls"]): Round => ({
	content: "",
	toolCalls,
});
const reply = (body: string, suggestions: string[] = []) =>
	round(call("reply", { body, suggestions }));

const ANSWER =
	"Delivery took 4 890 Ft of your 10 000 Ft weekly limit yesterday.";

function fakes(over: Partial<AskDeps> = {}, rounds: Round[] = [reply(ANSWER)]) {
	const calls = {
		chats: [] as Opts[],
		sent: [] as string[],
	};
	const deps: Partial<AskDeps> = {
		thread: async () => [],
		aiOn: async () => true,
		loadPack: async () => ({ pack, refs: NO_REFS }),
		deliver: async (_u, c) => {
			calls.sent.push(c);
		},
		tools: () => [],
		chat: (async (opts: Opts) => {
			calls.chats.push({ ...opts, messages: structuredClone(opts.messages) });
			const next = rounds.shift();
			if (!next) throw new Error("unexpected chat call");
			return next;
		}) as typeof chatWithTools,
		...over,
	};
	return { calls, deps };
}

const contextOf = (calls: { chats: Opts[] }): Record<string, unknown> => {
	const messages = calls.chats[0]?.messages ?? [];
	return {
		question: messages.at(-1)?.content,
		...JSON.parse(
			String(messages[0]?.content ?? "")
				.split("\n")
				.at(-1) ?? "{}",
		),
	};
};

const historyOf = (calls: { chats: Opts[] }) =>
	(calls.chats[0]?.messages ?? []).slice(1, -1).map((m) => [m.role, m.content]);

const throwing = (async () => {
	throw new Error("http 503");
}) as typeof chatWithTools;

const sentAll = (calls: { sent: string[] }) =>
	calls.sent.map((s) => JSON.parse(s));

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

test("history keeps 10 turns within 30 minutes", async () => {
	assert.deepEqual(
		[HISTORY_MAX_TURNS, HISTORY_MAX_CHARS, HISTORY_GAP_MS],
		[10, 4000, 30 * 60_000],
	);
	const thread = Array.from({ length: 12 }, (_, i) =>
		i % 2 === 0
			? mine(i + 1, (12 - i) * 25 * 60_000, `q${i}`)
			: moosa(i + 1, (12 - i) * 25 * 60_000, `a${i}`),
	);
	const { calls, deps } = fakes({ thread: async () => thread });
	await askMoosa("u1", "and now?", deps, at, 13);
	const turns = historyOf(calls);
	assert.equal(turns.length, 10);
	assert.deepEqual(turns[0], ["user", "q2"]);
	assert.deepEqual(turns.at(-1), ["assistant", "a11"]);
	assert.deepEqual(
		recentHistory(
			[mine(1, 61 * 60_000, "cut"), mine(2, 30 * 60_000, "kept")],
			"u1",
			at,
		).map((t) => t.text),
		["kept"],
	);
	const long = [
		mine(1, 3000, "a".repeat(1500)),
		mine(2, 2000, "b".repeat(1500)),
		mine(3, 1000, "c".repeat(1500)),
	];
	assert.deepEqual(
		recentHistory(long, "u1", at).map((t) => t.text[0]),
		["b", "c"],
	);
});

test("topic switch carries nothing", async () => {
	const thread = [
		mine(1, 120_000, "how was my november?"),
		moosa(2, 90_000, "In November you spent 204 024 Ft, most on groceries."),
		mine(3, 60_000, "and the biggest shop?"),
		moosa(4, 30_000, "Lidl, 61 200 Ft."),
	];
	const { calls, deps } = fakes({ thread: async () => thread });
	await askMoosa("u1", "what about my gym goal", deps, at, 5);
	assert.deepEqual(historyOf(calls), [
		["user", "how was my november?"],
		["assistant", "In November you spent 204 024 Ft, most on groceries."],
		["user", "and the biggest shop?"],
		["assistant", "Lidl, 61 200 Ft."],
	]);
	const context = contextOf(calls);
	assert.deepEqual(
		Object.keys(context).sort(),
		["question", "language", ...Object.keys(pack)].sort(),
	);
	assert.equal(context.question, "what about my gym goal");
	assert.ok(!/november|lidl|biggest/i.test(JSON.stringify(context)));
});

test("a thread that cannot be read still gets an answer", async () => {
	const { calls, deps } = fakes({ thread: async () => [] });
	assert.match((await askMoosa("u1", "Why?", deps, at)) ?? "", /4 890/);
	assert.deepEqual(historyOf(calls), []);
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
	assert.equal(contextOf(calls).question, "Why was yesterday red?");
	assert.equal(contextOf(calls).language, "en");
	assert.deepEqual(contextOf(calls).yesterday, pack.yesterday);
});

test("the guard reads numbers against the facts and allows 1200 characters", () => {
	assert.ok(!guardAnswer("3000 Ft fits.", pack));
	assert.ok(guardAnswer("You have 2 300 Ft left.", pack));
	assert.ok(!guardAnswer("That was a bad day.", pack));
	assert.ok(guardAnswer("x".repeat(1200), pack));
	assert.ok(!guardAnswer("x".repeat(1201), pack));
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

const coffee = {
	type: "limit",
	originalWords: "coffee",
	subject: "coffee",
	cap: { amount: "5000", currency: "HUF" },
	period: "week",
} as const;

test("a goal card is replayed as a sentence, like every other card", () => {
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
			text: "Add this goal? At most 5 000 Ft a week on coffee",
		},
	]);
});

const ID1 = "33333333-3333-4333-8333-333333333333";
const ID2 = "44444444-4444-4444-8444-444444444444";
const cardFor = (id: string, category: string): MoosaCard => ({
	body: `Mark it as ${category}?`,
	title: `Wolt · ${category}`,
	detail: null,
	confirm: "Yes",
	action: { type: "payment_set", side: "out", id, category },
});
const categorise: AnyTool = {
	kind: "write",
	name: "categorise",
	description: "Categorise a purchase",
	args: z.object({ purchase: z.string(), category: z.string() }),
	card: async (a: { purchase: string; category: string }) => ({
		card: cardFor(a.purchase === "p1" ? ID1 : ID2, a.category),
	}),
};

test("answer then cards in order", async () => {
	const { calls, deps } = fakes({ tools: () => [categorise] }, [
		round(
			call("categorise", { purchase: "p1", category: "groceries" }),
			call("categorise", { purchase: "p2", category: "gift" }),
		),
		reply("Here are both to confirm.", ["What else did I buy at Wolt?"]),
	]);
	const body = await askMoosa(
		"u1",
		"the first was groceries, the second a gift",
		deps,
		at,
		41,
	);
	assert.equal(body, "Here are both to confirm.");
	const [answer, ...cards] = sentAll(calls);
	assert.deepEqual(moosaAnswerSchema.parse(answer), {
		type: "answer",
		body: "Here are both to confirm.",
		reason: "answered",
		suggestions: ["What else did I buy at Wolt?"],
	});
	assert.deepEqual(
		cards.map((c) => moosaProposalSchema.parse(c)),
		[
			{ type: "proposal", asked: 41, ...cardFor(ID1, "groceries") },
			{ type: "proposal", asked: 41, ...cardFor(ID2, "gift") },
		],
	);
	assert.deepEqual(
		calls.chats[0]?.tools.map((t) => t.function.name),
		["categorise", "reply"],
	);
});

test("picker is delivered as clarify", async () => {
	const PICKER = "Which one: 50 000 Ft on 1 Dec or 50 000 Ft on 3 Nov?";
	const moneyIn: AnyTool = {
		kind: "write",
		name: "money_in_set",
		description: "What a payment in was",
		args: z.object({ category: z.string() }),
		card: async () => ({ picker: PICKER }),
	};
	const { calls, deps } = fakes({ tools: () => [moneyIn] }, [
		round(call("money_in_set", { category: "salary" })),
	]);
	assert.equal(
		await askMoosa("u1", "That 50 000 was my salary", deps, at, 3),
		PICKER,
	);
	assert.deepEqual(sentAll(calls), [
		{ type: "answer", body: PICKER, reason: "clarify" },
	]);
	assert.equal(calls.chats.length, 1);
	const next = fakes(
		{
			thread: async () => [
				mine(3, 60_000, "That 50 000 was my salary"),
				{
					seq: 4,
					senderId: "moosa",
					time: ago(50_000),
					content: calls.sent[0],
				},
			],
		},
		[reply("Here it is to confirm.")],
	);
	await askMoosa("u1", "the one on 3 Nov", next.deps, at, 5);
	assert.deepEqual(historyOf(next.calls), [
		["user", "That 50 000 was my salary"],
	]);
	assert.equal(contextOf(next.calls).question, "the one on 3 Nov");
	assert.ok(!JSON.stringify(next.calls.chats).includes("1 Dec"));
});

test("error delivers ASK_ERROR", async () => {
	assert.equal(ASK_ERROR, "I couldn't reach my brain just now, try again.");
	const down = fakes({ chat: throwing });
	assert.equal(await askMoosa("u1", "Why?", down.deps, at), ASK_ERROR);
	assert.deepEqual(sentAll(down.calls), [
		{ type: "answer", body: ASK_ERROR, reason: "unavailable" },
	]);
	const invented = fakes({}, [
		reply("You spent 9 999 Ft."),
		reply("You spent 9 999 Ft."),
	]);
	assert.equal(await askMoosa("u1", "How much?", invented.deps, at), ASK_ERROR);
	assert.equal(invented.calls.chats.length, 2);
	const crash = fakes({
		loadPack: async () => {
			throw new Error("db down");
		},
	});
	assert.equal(await askMoosa("u1", "Why?", crash.deps, at), ASK_ERROR);
	assert.equal(sentBody(crash.calls), ASK_ERROR);
	assert.equal(crash.calls.chats.length, 0);
	const hu = fakes({ chat: throwing });
	const said = await askMoosa("u1", "Mennyit költöttem tegnap?", hu.deps, at);
	assert.equal(said, inLang("hu", ASK_ERROR));
	assert.notEqual(said, ASK_ERROR);
});

test("gates busy, too long and ai off are unchanged and reach no model", async () => {
	const busy = Array.from({ length: ASK_LIMIT + 1 }, (_, i) => ({
		seq: i + 1,
		senderId: "u1",
		time: ago(0),
		content: "q",
	}));
	const gates: [Partial<AskDeps>, string, string, string][] = [
		[{ thread: async () => busy }, "Why?", ASK_BUSY, "busy"],
		[{}, "a".repeat(MOOSA_QUESTION_MAX + 1), ASK_TOO_LONG, "too_long"],
		[{ aiOn: async () => false }, "Why?", ASK_AI_OFF, "ai_off"],
	];
	for (const [over, question, line, reason] of gates) {
		const f = fakes(over);
		assert.equal(await askMoosa("u1", question, f.deps, at), line);
		assert.deepEqual(sentAll(f.calls), [
			{ type: "answer", body: line, reason },
		]);
		assert.equal(f.calls.chats.length, 0);
	}
	const empty = fakes();
	assert.equal(await askMoosa("u1", "   ", empty.deps, at), null);
	assert.equal(empty.calls.sent.length + empty.calls.chats.length, 0);
});

test("with the AI switch off nothing is loaded", async () => {
	const boom = async () => {
		throw new Error("must not run");
	};
	const f = fakes({
		aiOn: async () => false,
		loadPack: boom,
		chat: boom as unknown as typeof chatWithTools,
		tools: () => {
			throw new Error("must not run");
		},
	});
	assert.equal(await askMoosa("u1", "Why?", f.deps, at), ASK_AI_OFF);
});

test("the rate limit counts the user's own recent messages", () => {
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
	assert.ok(recentQuestions([...own, msg("u", 9)], "u", at) > ASK_LIMIT);
});

test("every outcome carries its reason", async () => {
	const reasonOf = async (
		over: Partial<AskDeps>,
		rounds?: Round[],
		q = "Why?",
	) => {
		const f = fakes(over, rounds);
		await askMoosa("u1", q, f.deps, at);
		return sent(f.calls).reason;
	};
	assert.equal(await reasonOf({}), "answered");
	assert.equal(
		await reasonOf({}, [reply("Which purchase do you mean, Wolt or Lidl?")]),
		"clarify",
	);
	assert.equal(await reasonOf({ aiOn: async () => false }), "ai_off");
	assert.equal(await reasonOf({}, undefined, "a".repeat(301)), "too_long");
	assert.equal(await reasonOf({}, []), "unavailable");
	assert.equal(
		await reasonOf({
			loadPack: async () => {
				throw new Error("db down");
			},
		}),
		"unavailable",
	);
});

test("only suggestions that fit are delivered, at most 3", async () => {
	const long = "x".repeat(MOOSA_QUESTION_MAX + 1);
	const { calls, deps } = fakes({}, [
		reply(ANSWER, ["And last week?", long, "Where did I spend most?"]),
	]);
	await askMoosa("u1", "Why?", deps, at);
	assert.deepEqual(sent(calls).suggestions, [
		"And last week?",
		"Where did I spend most?",
	]);
	const none = fakes({}, [reply(ANSWER, [long])]);
	await askMoosa("u1", "Why?", none.deps, at);
	assert.ok(!("suggestions" in JSON.parse(none.calls.sent[0] ?? "{}")));
});

test("a card or an answer that does not fit its shape is not sent", async () => {
	const bad: AnyTool = {
		...categorise,
		card: async () => ({
			card: { ...cardFor(ID1, "groceries"), title: "t".repeat(400) },
		}),
	};
	const f = fakes({ tools: () => [bad] }, [
		round(call("categorise", { purchase: "p1", category: "groceries" })),
		reply("Here it is to confirm."),
	]);
	await askMoosa("u1", "that was groceries", f.deps, at);
	assert.deepEqual(sentAll(f.calls), [
		{ type: "answer", body: ASK_ERROR, reason: "unavailable" },
	]);
	const list = fakes({}, [reply("1. a\n".repeat(241))]);
	await askMoosa("u1", "list it", list.deps, at);
	assert.deepEqual(sentAll(list.calls), [
		{ type: "answer", body: ASK_ERROR, reason: "unavailable" },
	]);
});

test("a failed delivery still returns the answer", async () => {
	const { deps } = fakes({
		deliver: async () => {
			throw new Error("dotwire down");
		},
	});
	assert.match((await askMoosa("u1", "Why?", deps, at)) ?? "", /4 890/);
});

test("the log line says how the turn went and holds no words", async (t) => {
	const spending: AnyTool = {
		kind: "read",
		name: "spending",
		description: "Spending over a period",
		args: z.object({}),
		run: async () => ({ total: "61 200 Ft" }),
	};
	const info = t.mock.method(console, "info", () => {});
	const { deps } = fakes({ tools: () => [spending] }, [
		round(call("spending")),
		reply("You spent 61 200 Ft at Wolt."),
	]);
	await askMoosa("u1", "how much at wolt", deps, at);
	await askMoosa("u1", "how much at wolt", fakes({ chat: throwing }).deps, at);
	await askMoosa(
		"u1",
		"how much at wolt",
		fakes({ aiOn: async () => false }).deps,
		at,
	);
	const lines = info.mock.calls
		.map((c) => c.arguments.join(" "))
		.filter((l) => /^\[moosa\] ask \S+ by=/.test(l));
	assert.equal(lines.length, 3);
	assert.match(
		lines[0] ?? "",
		/^\[moosa\] ask answered by=model steps=2 tools=spending ms=\d+$/,
	);
	assert.match(
		lines[1] ?? "",
		/^\[moosa\] ask unavailable by=error steps=1 tools= ms=\d+$/,
	);
	assert.match(
		lines[2] ?? "",
		/^\[moosa\] ask ai_off by=gate steps=0 tools= ms=\d+$/,
	);
	assert.ok(!lines.some((l) => /wolt/i.test(l)));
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
		{
			from: "moosa",
			text: "(The user confirmed the card, it is done: Saved.)",
		},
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
		label: "Wolt · 9 999 Ft",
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
	assert.equal(contextOf(calls).question, "was this planned?");
	assert.deepEqual(contextOf(calls).viewing, {
		screen: "purchase",
		label: "Wolt · 9 999 Ft",
	});
	assert.deepEqual(historyOf(calls), [
		["user", "why so much?"],
		["assistant", "Delivery went over."],
	]);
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
	assert.deepEqual(contextOf(calls).viewing, {
		screen: "purchase",
		label: "Wolt · 9 999 Ft",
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
	assert.deepEqual(contextOf(calls).viewing, {
		screen: "purchase",
		label: "Wolt · 9 999 Ft",
	});
	assert.equal((contextOf(calls).recent as unknown[]).length, 1);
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

const planned = (seen: ToolCtx[]): AnyTool => ({
	kind: "write",
	name: "purchase_context",
	description: "Why a purchase was made",
	args: z.object({ purchase: z.string() }),
	card: async (a: { purchase: string }, ctx: ToolCtx) => {
		seen.push(ctx);
		const p = ctx.refs.purchases.get(a.purchase);
		return p
			? {
					card: {
						body: "Save this?",
						title: p.title,
						detail: "Planned it",
						confirm: "Save it",
						action: {
							type: "purchase_context",
							transactionId: p.id,
							kind: "planned",
							note: null,
						},
					},
				}
			: { ask: "Which purchase do you mean?" };
	},
});

test("a viewed purchase outside recent is loaded from the user's rows and can be acted on", async () => {
	const seen: ToolCtx[] = [];
	const { calls, deps } = fakes(
		{
			loadPack: async () => withWolt(),
			findPurchase: async () => ({
				...older,
				occurredAt: new Date("2026-12-03T15:30:00.000Z"),
			}),
			tools: () => [planned(seen)],
		},
		[
			round(call("purchase_context", { purchase: "v2" })),
			reply("Here it is to confirm."),
		],
	);
	await askMoosa("u1", viewingAt({ transactionId: OTHER_ID }), deps, at, 9);
	const context = contextOf(calls);
	assert.equal((context.viewing as { purchase?: string }).purchase, "v2");
	const added = (context.recent as { ref: string; amount: string }[]).at(-1);
	assert.deepEqual([added?.ref, added?.amount], ["v2", "12500.00"]);
	assert.equal(seen[0]?.refs.purchases.get("v2")?.settled, false);
	const card = moosaProposalSchema.parse(JSON.parse(calls.sent[1] ?? ""));
	assert.equal(card.asked, 9);
	assert.equal(card.action.type, "purchase_context");
	assert.equal(
		card.action.type === "purchase_context" && card.action.transactionId,
		OTHER_ID,
	);
	assert.equal(NO_REFS.purchases.size, 0);
});

test("an older viewed purchase is settled, and its amount is a fact but the label's is not", async () => {
	const seen: ToolCtx[] = [];
	const { deps } = fakes(
		{
			loadPack: async () => withWolt(),
			findPurchase: async () => older,
			tools: () => [planned(seen)],
		},
		[round(call("purchase_context", { purchase: "v2" })), reply("Here it is.")],
	);
	await askMoosa("u1", viewingAt({ transactionId: OTHER_ID }), deps, at);
	assert.equal(seen[0]?.refs.purchases.get("v2")?.settled, true);
	const say = (...bodies: string[]) =>
		fakes(
			{ loadPack: async () => withWolt(), findPurchase: async () => older },
			bodies.map((b) => reply(b)),
		).deps;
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
		await askMoosa(
			"u1",
			viewingAt(),
			say("Wolt was 9 999 Ft.", "Wolt was 9 999 Ft."),
			at,
		),
		ASK_ERROR,
	);
});

test("told words reach the model", async () => {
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
	const { calls, deps } = fakes({
		loadPack: async () => ({ pack: withTold, refs: NO_REFS }),
	});
	await askMoosa("u1", "How much were my skiing expenses?", deps, at);
	assert.deepEqual(contextOf(calls).told, [line]);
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
	const input = JSON.stringify(f.calls.chats);
	assert.ok(!/Kovács|Anna/.test(input));
	assert.match(input, /my half of the skiing trip/);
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

test("sorting purchases delivers an answer that opens the question deck", async () => {
	const openDeck: AnyTool = {
		kind: "write",
		name: "open_deck",
		description: "Open the deck",
		args: z.object({}),
		card: async () => ({ open: "questions" }),
	};
	const { calls, deps } = fakes({ tools: () => [openDeck] }, [
		round(call("open_deck")),
		reply("Swipe through them here."),
	]);
	await askMoosa("u1", "help me sort my purchases", deps, at, 7);
	const [answer] = sentAll(calls);
	assert.equal(moosaAnswerSchema.parse(answer).open, "questions");
});

test("history keeps an offer only on Moosa's latest turn", () => {
	const thread = [
		mine(1, 5 * 60_000, "how much at Cooltour Bar?"),
		moosa(2, 4 * 60_000, "12 000 Ft. Want me to file Cooltour Bar under bars?"),
		mine(3, 3 * 60_000, "how much at Wolt?"),
		moosa(4, 2 * 60_000, "8 000 Ft. Should I set a delivery limit?"),
	];
	assert.deepEqual(recentHistory(thread, "u1", at), [
		{ from: "user", text: "how much at Cooltour Bar?" },
		{ from: "moosa", text: "12 000 Ft." },
		{ from: "user", text: "how much at Wolt?" },
		{ from: "moosa", text: "8 000 Ft. Should I set a delivery limit?" },
	]);
});

test("the answer to the money in picker reaches the write tools with the question before it", async () => {
	const PICKER = "Which one: 50 000 Ft on 1 Dec or 50 000 Ft on 3 Nov?";
	const seen: ToolCtx[] = [];
	const moneyIn: AnyTool = {
		kind: "write",
		name: "money_in_set",
		description: "What a payment in was",
		args: z.object({ category: z.string() }),
		card: async (_a, ctx) => {
			seen.push(ctx);
			return { ask: "which?" };
		},
	};
	const thread = [
		mine(3, 60_000, "That 50 000 was my salary"),
		moosa(4, 50_000, PICKER),
	];
	const next = fakes({ thread: async () => thread, tools: () => [moneyIn] }, [
		round(call("money_in_set", { category: "salary" })),
		reply("Which one do you mean?"),
	]);
	await askMoosa("u1", "the one on 3 Nov", next.deps, at, 5);
	assert.equal(seen[0]?.earlier, "That 50 000 was my salary");
	assert.equal(seen[0]?.question, "the one on 3 Nov");
	assert.ok(!JSON.stringify(next.calls.chats).includes("1 Dec"));

	const later = fakes(
		{
			thread: async () => [
				...thread,
				mine(5, 40_000, "the one on 3 Nov"),
				moosa(6, 30_000, "Here it is to confirm."),
			],
			tools: () => [moneyIn],
		},
		[round(call("money_in_set", { category: "salary" })), reply("Okay.")],
	);
	await askMoosa("u1", "and what about rent", later.deps, at, 7);
	assert.equal(seen[1]?.earlier, undefined);
});

test("cards made before the honest error are still delivered", async () => {
	const { calls, deps } = fakes({ tools: () => [categorise] }, [
		round(call("categorise", { purchase: "p1", category: "groceries" })),
		reply("You spent 9 999 Ft."),
		reply("You spent 9 999 Ft."),
	]);
	assert.equal(
		await askMoosa("u1", "the Wolt one was groceries", deps, at, 8),
		ASK_ERROR,
	);
	assert.deepEqual(sentAll(calls), [
		{ type: "answer", body: ASK_ERROR, reason: "unavailable" },
		{ type: "proposal", asked: 8, ...cardFor(ID1, "groceries") },
	]);
});
