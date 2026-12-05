// Run from the repo root:
//   pnpm --filter @moosa/api exec tsx --test test/pause.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal } from "@moosa/shared";
import type { StructuredClient } from "../src/lib/llm-seam";
import {
	makePauseQuestionGenerator,
	PAUSE_TASK,
	pauseQuestionSchema,
} from "../src/lib/pause/llm";
import { buildPauseQuestion, withTimeout } from "../src/lib/pause/question";
import { keptLine, type Room, roomFrom, roomLine } from "../src/lib/pause/room";
import {
	dayClause,
	inferCategory,
	matchGoals,
	normalizeSite,
	type PastReflection,
	rulesQuestion,
} from "../src/lib/pause/rules";
import { computeDailyReview } from "../src/lib/score/index";
import {
	input as dayInput,
	limitGoal,
	makeBuilder,
	steadyHistory,
} from "./score/helpers";

const id = "00000000-0000-0000-0000-000000000001";

const fitness: Goal = {
	id,
	type: "swap",
	originalWords: "After the gym I want a protein shake instead of a burger",
	situation: "after the gym",
	avoid: "burger",
	prefer: "protein shake",
};
const getFit: Goal = {
	id,
	type: "limit",
	originalWords: "I want to get fit and spend max 20k a month on takeaway",
	subject: "takeaway",
	cap: { amount: "20000", currency: "HUF" },
	period: "month",
};
const delivery: Goal = {
	id,
	type: "limit",
	originalWords: "Spend less on food delivery.",
	subject: "food delivery",
	cap: { amount: "15000", currency: "HUF" },
	period: "week",
};
const hungarian: Goal = {
	id,
	type: "swap",
	originalWords: "Kevesebb ételrendelés, több főzés",
	situation: "este",
	avoid: "ételrendelés",
	prefer: "főzés otthon",
};
const saving: Goal = {
	id,
	type: "save_toward",
	originalWords: "Save 300k for Lisbon in summer",
	target: { amount: "300000", currency: "HUF" },
	by: "2027-06-01",
};

const ask = (
	site: string,
	items: string[],
	goals: Goal[],
	history: PastReflection[] = [],
) => rulesQuestion({ site, itemNames: items, goals, history });

test("normalizeSite strips scheme, www and paths", () => {
	assert.equal(normalizeSite("https://www.Wolt.com/hu/checkout"), "wolt.com");
	assert.equal(normalizeSite("myprotein.hu"), "myprotein.hu");
});

test("inferCategory: sites and item names, EN + HU", () => {
	assert.equal(
		inferCategory("wolt.com", ["Big Mac menü"]).category,
		"fast_food",
	);
	assert.deepEqual(inferCategory("wolt.com", ["Big Mac menü"]).tags, [
		"fast_food",
		"delivery",
	]);
	assert.equal(inferCategory("wolt.com", ["Pad thai"]).category, "delivery");
	assert.equal(
		inferCategory("myprotein.hu", ["Impact Whey 1kg"]).category,
		"fitness",
	);
	assert.equal(
		inferCategory("shop.example", ["Csokis fehérjepor 1 kg"]).category,
		"fitness",
	);
	assert.equal(
		inferCategory("ikea.com", ["KIVIK kanapé"]).category,
		"furniture",
	);
	assert.equal(
		inferCategory("shop.example", ["3-seat sofa, grey"]).category,
		"furniture",
	);
	assert.equal(
		inferCategory("alza.hu", ["AirPods Pro 2"]).category,
		"electronics",
	);
	assert.equal(inferCategory("zalando.hu", ["Hoodie"]).category, "clothing");
	assert.equal(
		inferCategory("tesco.hu", ["Fagyasztott pizza", "Tej 2,8%"]).category,
		"groceries",
	);
	assert.equal(inferCategory("unknown.shop", ["Thing"]).category, "other");
	// "Delivery fee" on a furniture shop is not food delivery.
	assert.deepEqual(inferCategory("ikea.com", ["Sofa", "Delivery fee"]).tags, [
		"furniture",
	]);
});

test("acceptance: protein powder with a fitness goal is aligned", () => {
	const r = ask("myprotein.hu", ["Impact Whey Protein 1kg"], [fitness]);
	assert.equal(r.alignment, "aligned");
	assert.equal(r.goalWords, fitness.originalWords);
	assert.match(r.question, /Nice pick/);
	assert.match(r.question, /habit/);
});

test("aligned through the goal's wider theme (get fit), not its limit", () => {
	const r = ask("gymbeam.hu", ["Creatine monohydrate"], [getFit]);
	assert.equal(r.alignment, "aligned");
	assert.equal(r.goalWords, getFit.originalWords);
});

test("acceptance: McDonald's delivery with a relevant goal is off goal", () => {
	for (const goal of [delivery, fitness, getFit, hungarian]) {
		const r = ask("wolt.com", ["McDonald's Big Mac menü"], [goal]);
		assert.equal(r.alignment, "off_goal", goal.originalWords);
		assert.equal(r.goalWords, goal.originalWords);
		assert.match(r.question, /want this right now/);
	}
	const direct = ask("mcdonalds.hu", ["Big Mac"], [delivery]);
	assert.equal(direct.alignment, "off_goal");
});

test("a couch while saving is off goal and asks if it can wait", () => {
	const r = ask("ikea.com", ["KIVIK sofa"], [saving]);
	assert.equal(r.alignment, "off_goal");
	assert.match(r.question, /saving toward “Save 300k for Lisbon in summer”/);
	assert.match(r.question, /can this wait/i);
});

test("groceries while saving stay neutral", () => {
	const r = ask("tesco.hu", ["Tej", "Kenyér"], [saving]);
	assert.equal(r.alignment, "neutral");
	assert.equal(r.goalWords, null);
});

test("HU swap goal: groceries fit 'more cooking'", () => {
	const r = ask("kifli.hu", ["Csirkemell", "Rizs"], [hungarian]);
	assert.equal(r.alignment, "aligned");
});

test("acceptance: no goals is neutral with an open question", () => {
	const r = ask("wolt.com", ["Big Mac"], []);
	assert.equal(r.alignment, "neutral");
	assert.equal(r.goalWords, null);
	assert.match(r.question, /\?$/);
	assert.match(r.question, /really want/);
});

test("unrelated goals stay neutral", () => {
	const r = ask("alza.hu", ["USB-C cable"], [delivery]);
	assert.equal(r.alignment, "neutral");
});

test("matchGoals prefers limit/avoid over prefer", () => {
	const m = matchGoals(["fast_food", "delivery"], [fitness, delivery]);
	assert.equal(m.alignment, "off_goal");
});

const past = (
	decision: "left" | "continued",
	category = "fast_food",
	site = "wolt.com",
): PastReflection => ({ category, site, decision, createdAt: new Date() });

test("past reflections on similar purchases shape the question", () => {
	const once = ask("wolt.com", ["Big Mac"], [delivery], [past("left")]);
	assert.match(
		once.question,
		/^Last time you paused on fast food, you chose to leave it\./,
	);
	const many = ask(
		"foodora.hu",
		["Whopper"],
		[delivery],
		[past("left"), past("continued"), past("left")],
	);
	assert.match(
		many.question,
		/paused on fast food 3 times before and left it 2 of them/,
	);
	// Same site counts even when the category differs.
	const site = ask("wolt.com", ["Pad thai"], [], [past("continued")]);
	assert.match(
		site.question,
		/Last time you paused on wolt\.com, you went ahead/,
	);
	// Unrelated history is ignored.
	const none = ask("ikea.com", ["Sofa"], [], [past("left")]);
	assert.doesNotMatch(none.question, /Last time/);
});

test("copy never shames or talks about bodies", () => {
	const cases = [
		ask("myprotein.hu", ["Whey"], [fitness]),
		ask("wolt.com", ["Big Mac"], [delivery], [past("continued")]),
		ask("ikea.com", ["Sofa"], [saving]),
		ask("unknown.shop", ["Thing"], []),
		ask("zara.com", ["Jeans"], [delivery]),
	];
	for (const c of cases) {
		assert.doesNotMatch(
			c.question,
			/calorie|diet|weight|fat|lazy|shame|guilt|should(n't| not)|bad/i,
		);
		assert.ok(c.question.length <= 280);
	}
});

const input = {
	site: "myprotein.hu",
	itemNames: ["Impact Whey"],
	goals: [fitness],
	history: [],
	total: { amount: "12990", currency: "HUF" },
};

test("buildPauseQuestion: default generator without a key uses rules, no network", async () => {
	const key = process.env.MISTRAL_API_KEY;
	delete process.env.MISTRAL_API_KEY;
	const realFetch = globalThis.fetch;
	let fetched = 0;
	globalThis.fetch = (async () => {
		fetched++;
		throw new Error("no network in tests");
	}) as typeof fetch;
	try {
		const q = await buildPauseQuestion(input);
		assert.equal(q.source, "rules");
		assert.equal(q.alignment, "aligned");
		assert.equal(fetched, 0);
	} finally {
		globalThis.fetch = realFetch;
		if (key !== undefined) process.env.MISTRAL_API_KEY = key;
	}
});

test("buildPauseQuestion: slow LLM times out to rules quickly", async () => {
	const start = Date.now();
	const q = await buildPauseQuestion(input, {
		timeoutMs: 100,
		llm: () => new Promise((r) => setTimeout(() => r(null), 5000).unref()),
	});
	assert.equal(q.source, "rules");
	assert.ok(Date.now() - start < 500);
});

test("buildPauseQuestion: failing or bad LLM output falls back", async () => {
	const thrown = await buildPauseQuestion(input, {
		llm: async () => {
			throw new Error("down");
		},
	});
	assert.equal(thrown.source, "rules");
	const shaming = await buildPauseQuestion(input, {
		llm: async () => ({
			alignment: "aligned",
			question: "Think about the calories before you buy this?",
		}),
	});
	assert.equal(shaming.source, "rules");
});

test("buildPauseQuestion: LLM rewords, but a rules goal match keeps its alignment", async () => {
	let seen: unknown;
	const q = await buildPauseQuestion(input, {
		llm: async (i) => {
			seen = i;
			return {
				alignment: "off_goal",
				question: "This fits your gym habit. Within budget this week?",
			};
		},
	});
	assert.equal(q.source, "llm");
	assert.equal(q.alignment, "aligned");
	assert.equal(
		q.question,
		"This fits your gym habit. Within budget this week?",
	);
	// Only minimal structured data reaches the LLM.
	assert.deepEqual(Object.keys(seen as object).sort(), [
		"category",
		"goals",
		"itemNames",
		"rules",
		"similarPauses",
		"site",
		"total",
	]);
});

// --- Real client wiring (#7), with an injected fake client ---

type FakeCall = Parameters<StructuredClient>[0];

/** A fake of the shared client: answers with `reply`, or the caller's fallback. */
function fakeClient(reply: unknown | "fallback" | Error) {
	const calls: FakeCall[] = [];
	const client = (async (opts: FakeCall) => {
		calls.push(opts);
		if (reply instanceof Error) throw reply;
		if (reply === "fallback") return opts.fallback;
		return reply;
	}) as StructuredClient;
	return { client, calls };
}

const live = () => true;

const wolt = {
	site: "wolt.com",
	itemNames: ["McDonald's Big Mac Menu"],
	goals: [delivery],
	history: [],
	total: { amount: "4290", currency: "HUF" },
};

test("wired generator: valid LLM text is used, source llm, minimal input sent", async () => {
	const text =
		"You said “Spend less on food delivery”. Is this something you want right now?";
	const { client, calls } = fakeClient({
		alignment: "off_goal",
		question: text,
	});
	const q = await buildPauseQuestion(wolt, {
		llm: makePauseQuestionGenerator({ client, isLive: live }),
	});
	assert.equal(q.source, "llm");
	assert.equal(q.question, text);
	assert.equal(q.alignment, "off_goal");
	assert.equal(calls.length, 1);
	assert.equal(calls[0].task, PAUSE_TASK);
	assert.equal(calls[0].schema, pauseQuestionSchema);
	assert.deepEqual(calls[0].input, {
		site: "wolt.com",
		category: q.category,
		itemNames: ["McDonald's Big Mac Menu"],
		total: { amount: "4290", currency: "HUF" },
		goals: [{ type: "limit", words: "Spend less on food delivery." }],
		rules: { alignment: "off_goal", goalWords: "Spend less on food delivery." },
		similarPauses: { count: 0, left: 0, continued: 0 },
	});
});

test("wired generator: a rules goal match keeps its alignment", async () => {
	const { client } = fakeClient({
		alignment: "aligned",
		question: "Is this delivery something you want right now?",
	});
	const q = await buildPauseQuestion(wolt, {
		llm: makePauseQuestionGenerator({ client, isLive: live }),
	});
	assert.equal(q.source, "llm");
	assert.equal(q.alignment, "off_goal");
});

test("wired generator: neutral rules let the LLM classify", async () => {
	const { client } = fakeClient({
		alignment: "aligned",
		question: "Nice find. Does it fit your budget this month?",
	});
	const q = await buildPauseQuestion(
		{ ...wolt, site: "unknown.shop", itemNames: ["Thing"], goals: [] },
		{ llm: makePauseQuestionGenerator({ client, isLive: live }) },
	);
	assert.equal(q.source, "llm");
	assert.equal(q.alignment, "aligned");
});

test("wired generator: client fallback, throw and timeout all give rules", async () => {
	const rules = await buildPauseQuestion(wolt, { llm: async () => null });
	for (const reply of ["fallback", new Error("down")] as const) {
		const { client } = fakeClient(reply);
		const q = await buildPauseQuestion(wolt, {
			llm: makePauseQuestionGenerator({ client, isLive: live }),
		});
		assert.deepEqual(q, rules);
	}
	const never = (() => new Promise(() => {})) as unknown as StructuredClient;
	const t0 = Date.now();
	const q = await buildPauseQuestion(wolt, {
		timeoutMs: 50,
		llm: makePauseQuestionGenerator({ client: never, isLive: live }),
	});
	assert.deepEqual(q, rules);
	assert.ok(Date.now() - t0 < 400);
});

test("wired generator: mock mode skips the client and uses rules", async () => {
	const { client, calls } = fakeClient({
		alignment: "off_goal",
		question: "Is this something you want right now?",
	});
	const q = await buildPauseQuestion(wolt, {
		llm: makePauseQuestionGenerator({ client, isLive: () => false }),
	});
	assert.equal(calls.length, 0);
	assert.equal(q.source, "rules");
});

test("wired generator: guard rejects invented numbers, long, non-questions, banned words", async () => {
	for (const question of [
		"That is 9,999 Ft on delivery. Is this something you want right now?",
		"Quick pause. You set a goal. Is this something you want right now?",
		"This is something you want right now.",
		"Junk food again. Is this something you want right now?",
		"Szia! Ez tényleg kell most?",
	]) {
		const { client } = fakeClient({ alignment: "off_goal", question });
		const q = await buildPauseQuestion(wolt, {
			llm: makePauseQuestionGenerator({ client, isLive: live }),
		});
		assert.equal(q.source, "rules", question);
	}
	const { client } = fakeClient({
		alignment: "off_goal",
		question: "This order is 4,290 Ft. Is it something you want right now?",
	});
	const ok = await buildPauseQuestion(wolt, {
		llm: makePauseQuestionGenerator({ client, isLive: live }),
	});
	assert.equal(ok.source, "llm", "the given total may be quoted");
});

const reviewWith = (room: string, daysLeft: number) =>
	({
		goalCheckIns: [
			{
				type: "limit",
				goalId: id,
				label: "x",
				subject: "food delivery",
				period: "week",
				periodStart: "2026-12-01",
				periodEnd: "2026-12-07",
				cap: { amount: "15000", currency: "HUF" },
				spentSoFar: {
					amount: String(15000 - Number(room) * daysLeft),
					currency: "HUF",
				},
				todayRoom: { amount: room, currency: "HUF" },
				daysLeft,
			},
		],
	}) as unknown as Parameters<typeof roomFrom>[0];

test("room: figure and over-the-limit wording", () => {
	const r = reviewWith("1150", 2);
	const over = roomFrom(
		r,
		delivery,
		{ amount: "4890", currency: "HUF" },
		"2026-12-05",
	);
	assert.ok(over?.wouldExceed);
	assert.equal(
		roomLine(over),
		"This 4 890 Ft would take you over this week's food delivery limit: 2 300 Ft left.",
	);
	assert.equal(
		keptLine(over as Room),
		"That keeps you under your food delivery limit, with 2 300 Ft left.",
	);
	const fine = roomFrom(
		r,
		delivery,
		{ amount: "1000", currency: "HUF" },
		"2026-12-05",
	);
	assert.equal(
		roomLine(fine as Room),
		"2 300 Ft left of this week's food delivery limit.",
	);
	assert.equal(
		keptLine(fine as Room),
		"That keeps 1 000 Ft inside your food delivery limit.",
	);
	assert.equal(roomFrom(r, delivery, null, "2026-12-09"), null);
	assert.equal(roomFrom(r, saving, null, "2026-12-05"), null);
});

const checkIn = (
	period: "day" | "week",
	start: string,
	end: string,
	spent: string,
) =>
	({
		goalCheckIns: [
			{
				type: "limit",
				goalId: id,
				label: "x",
				subject: "food delivery",
				period,
				periodStart: start,
				periodEnd: end,
				cap: { amount: "10000", currency: "HUF" },
				spentSoFar: { amount: spent, currency: "HUF" },
				todayRoom: { amount: "0", currency: "HUF" },
				daysLeft: 1,
			},
		],
	}) as unknown as Parameters<typeof roomFrom>[0];

test("room: only a check-in containing today counts, left is cap minus spent", () => {
	const tomorrow = checkIn("day", "2026-12-06", "2026-12-06", "0");
	assert.equal(roomFrom(tomorrow, delivery, null, "2026-12-05"), null);
	const week = roomFrom(
		checkIn("week", "2026-12-01", "2026-12-07", "7700"),
		delivery,
		null,
		"2026-12-05",
	);
	assert.match(roomLine(week as Room), /2 300 Ft left/);
	const over = roomFrom(
		checkIn("week", "2026-12-01", "2026-12-07", "12000"),
		delivery,
		{ amount: "500", currency: "HUF" },
		"2026-12-05",
	);
	assert.equal(over?.remaining.amount, "0.00");
	assert.ok(over?.wouldExceed);
	assert.equal(keptLine(over as Room), null);
});

test("room line: at the cap, past the cap, with room left (#154)", () => {
	const line = (spent: string) =>
		roomLine(
			roomFrom(
				checkIn("week", "2026-12-01", "2026-12-07", spent),
				delivery,
				{ amount: "3500", currency: "HUF" },
				"2026-12-05",
			) as Room,
		);
	assert.equal(
		line("11200"),
		"You've used all of this week's food delivery limit, and 1 200 Ft beyond it.",
	);
	assert.equal(
		line("10000"),
		"You've used all of this week's food delivery limit.",
	);
	assert.equal(
		line("7000"),
		"This 3 500 Ft would take you over this week's food delivery limit: 3 000 Ft left.",
	);
	const at = roomFrom(
		checkIn("week", "2026-12-01", "2026-12-07", "10000"),
		delivery,
		{ amount: "3500", currency: "HUF" },
		"2026-12-05",
	) as Room;
	assert.equal(at.over.amount, "0.00");
	assert.equal(keptLine(at), null);
});

test("room: today's review counts a purchase made today", () => {
	const { b, add } = makeBuilder();
	const today = "2026-12-05";
	steadyHistory(add, "2026-10-01", "2026-12-04");
	add("2026-12-01", "19:00", 4000, "delivery", "Wolt", null);
	const roomNow = () =>
		roomFrom(computeDailyReview(dayInput(b, today)), limitGoal, null, today);
	assert.equal(roomNow()?.remaining.amount, "11000.00");
	add(today, "12:00", 3490, "delivery", "Wolt", null);
	assert.equal(roomNow()?.remaining.amount, "7510.00");
});

test("room line survives with the LLM off; reasons never reach the LLM", async () => {
	const room = roomFrom(
		reviewWith("1150", 2),
		delivery,
		{ amount: "4890", currency: "HUF" },
		"2026-12-05",
	);
	let seen = "";
	const q = await buildPauseQuestion(
		{
			site: "wolt.com",
			itemNames: ["Pizza"],
			goals: [delivery],
			history: [
				{
					category: "delivery",
					site: "wolt.com",
					decision: "left",
					createdAt: new Date(),
					reason: "SECRET-REASON-TEXT",
				},
			],
			total: { amount: "4890", currency: "HUF" },
			room,
		},
		{
			llm: async (input) => {
				seen = JSON.stringify(input);
				return null;
			},
		},
	);
	assert.match(q.roomLine ?? "", /2 300 Ft left/);
	assert.ok(seen.length > 0);
	assert.ok(!seen.includes("SECRET-REASON-TEXT"));
});

test("dayClause copy", () => {
	assert.equal(
		dayClause({ longDay: true, deadlineWithin48h: false }),
		"It's been a long day.",
	);
	assert.equal(
		dayClause({ longDay: false, deadlineWithin48h: true }),
		"You have a deadline coming up.",
	);
	assert.equal(
		dayClause({ longDay: true, deadlineWithin48h: true }),
		"Long day, and a deadline coming up.",
	);
	assert.equal(dayClause({ longDay: false, deadlineWithin48h: false }), null);
	assert.equal(dayClause(undefined), null);
	assert.equal(dayClause(null), null);
});

test("rulesQuestion carries the day clause before the base question", () => {
	const input = {
		site: "wolt.com",
		itemNames: ["Pizza"],
		goals: [delivery],
		history: [],
	};
	const plain = rulesQuestion(input).question;
	const withDay = rulesQuestion({
		...input,
		day: { longDay: true, deadlineWithin48h: false },
	}).question;
	assert.equal(withDay, `It's been a long day. ${plain}`);
});

test("day clause and room line survive with the LLM off", async () => {
	const room = roomFrom(
		reviewWith("1150", 2),
		delivery,
		{ amount: "4890", currency: "HUF" },
		"2026-12-05",
	);
	let called = false;
	const q = await buildPauseQuestion(
		{
			site: "wolt.com",
			itemNames: ["Pizza"],
			goals: [delivery],
			history: [],
			total: { amount: "4890", currency: "HUF" },
			room,
			day: { longDay: false, deadlineWithin48h: true },
		},
		{
			ai: false,
			llm: async () => {
				called = true;
				return null;
			},
		},
	);
	assert.ok(!called);
	assert.ok(q.question.includes("You have a deadline coming up."));
	assert.match(q.roomLine ?? "", /2 300 Ft left/);
});

test("only the day booleans are added to the LLM input", async () => {
	const base = {
		site: "wolt.com",
		itemNames: ["Pizza"],
		goals: [delivery],
		history: [],
		total: { amount: "4890", currency: "HUF" },
	};
	let withDay: Record<string, unknown> = {};
	let without: Record<string, unknown> = {};
	await buildPauseQuestion(
		{ ...base, day: { longDay: true, deadlineWithin48h: false } },
		{
			llm: async (i) => {
				withDay = i as Record<string, unknown>;
				return null;
			},
		},
	);
	await buildPauseQuestion(base, {
		llm: async (i) => {
			without = i as Record<string, unknown>;
			return null;
		},
	});
	assert.deepEqual(withDay.day, { longDay: true, deadlineWithin48h: false });
	const { day: _day, ...rest } = withDay;
	assert.deepEqual(rest, without);
});

test("withTimeout resolves null on hang or rejection", async () => {
	assert.equal(await withTimeout(new Promise(() => {}), 10), null);
	assert.equal(await withTimeout(Promise.reject(new Error("x")), 10), null);
	assert.equal(await withTimeout(Promise.resolve(5), 10), 5);
});
