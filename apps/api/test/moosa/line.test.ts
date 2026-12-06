import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import {
	type DailyReview,
	moosaLineSchema,
	type SafeToSpend,
} from "@moosa/shared";
import { type AskPack, buildPack, NO_REFS } from "../../src/lib/moosa/ask";
import {
	fallbackLine,
	LINE_TTL_MS,
	type LineDeps,
	lineCache,
	lineKey,
	moosaLine,
	okLine,
	safeLine,
	withSafe,
} from "../../src/lib/moosa/line";
import type { NowContext } from "../../src/lib/moosa/now";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { moosaLineRoute } = await import("../../src/routes/moosa-line");

const at = new Date("2026-12-05T17:00:00.000Z");
const WOLT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";

const now = {
	at: at.toISOString(),
	context: {
		weekday: "Saturday",
		timeOfDay: "evening",
		hoursBooked: 6,
		lastEventEnd: null,
		workoutToday: true,
		hoursSinceLastFoodPurchase: 5,
		deadlineWithin48h: false,
	},
	goals: [],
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

const base = buildPack(now, review, week, [], [], {
	at,
	recent: [
		{
			ref: "p1",
			day: "yesterday",
			time: "19:00",
			merchant: "Wolt",
			category: "food delivery",
			amount: "4890.00",
			currency: "HUF",
		},
	],
	patterns: [
		{
			ref: "n1",
			what: "food delivery on long Saturdays",
			seen: "3 of your last 4 long Saturdays",
			answer: "unreviewed",
		},
	],
	money: {
		budgetPerMonth: { amount: "150000.00", currency: "HUF" },
		budgetSetBy: "the user",
		regularIncomePerMonth: null,
		spentThisMonthNoBills: { amount: "124000.00", currency: "HUF" },
		daysLeftInMonth: 26,
		nextPayday: null,
		incomeKinds: [],
	},
});

const loaded = (pack: AskPack = base) => ({
	pack,
	refs: {
		...NO_REFS,
		purchases: new Map([["p1", { id: WOLT_ID, title: "Wolt" }]]),
	},
});

function fakes(over: Partial<LineDeps> = {}) {
	const calls = { asked: [] as Record<string, unknown>[], loads: 0 };
	const deps: LineDeps = {
		aiOn: async () => true,
		loadPack: async () => {
			calls.loads++;
			return loaded();
		},
		findPurchase: async () => null,
		safe: async () => null,
		ask: async (input) => {
			calls.asked.push(input);
			return { line: "2 300 Ft left for food delivery this week." };
		},
		...over,
	};
	return { calls, deps };
}

const viewWolt = { screen: "purchase" as const, transactionId: WOLT_ID };

test("rules write a natural line for each screen from the pack", () => {
	const pack = {
		...base,
		viewing: { screen: "purchase", label: "x", purchase: "p1" },
	} as AskPack;
	assert.equal(
		fallbackLine("today", base),
		"3 of your last 4 long Saturdays ended in food delivery; 2 300 Ft left for food delivery this week.",
	);
	assert.equal(fallbackLine("day", base), fallbackLine("today", base));
	assert.equal(
		fallbackLine("money", base),
		"About 1 000 Ft a day keeps you inside this month's budget for the 26 days left.",
	);
	assert.equal(
		fallbackLine("goals", base),
		"Food delivery is closest to its limit, with 2 300 Ft left this week.",
	);
	assert.equal(
		fallbackLine("days", base),
		"Food delivery on long Saturdays is your strongest pattern (3 of the last 4); the next one could be today.",
	);
	assert.equal(
		fallbackLine("purchase", pack),
		"This counts toward your food delivery limit, which had 2 300 Ft left this week.",
	);
	assert.equal(
		fallbackLine("week", base),
		"2 300 Ft left for food delivery this week.",
	);
	assert.equal(fallbackLine("pauses", base), null);
});

test("rules handle a limit past its cap calmly, and an empty pack with null", () => {
	const over = buildPack(
		now,
		{
			...review,
			goalCheckIns: [
				{
					...review.goalCheckIns[0],
					spentSoFar: { amount: "11200.00", currency: "HUF" },
				},
			],
		} as DailyReview,
		[],
		[],
	);
	assert.equal(
		fallbackLine("goals", over),
		"Food delivery is 1 200 Ft past this week's limit; it starts fresh next week.",
	);
	const empty = buildPack(
		{ ...now, similar: { ...now.similar, outcome: null, label: null } },
		null,
		[],
		[],
	);
	for (const s of [
		"today",
		"money",
		"goals",
		"days",
		"week",
		"pauses",
	] as const)
		assert.equal(fallbackLine(s, empty), null, s);
});

test("a guarded model line is used", async () => {
	const { calls, deps } = fakes();
	const out = await moosaLine("u1", { screen: "today" }, deps, at, lineCache());
	assert.equal(out.line, "2 300 Ft left for food delivery this week.");
	assert.equal(out.key, lineKey("today", out.line));
	assert.equal(calls.asked[0].screen, "today");
	assert.ok(moosaLineSchema.safeParse(out).success);
});

test("an invented number is guarded out and the rules line is used", async () => {
	const { deps } = fakes({
		ask: async () => ({ line: "Only 9 999 Ft left for food delivery." }),
	});
	const out = await moosaLine("u1", { screen: "week" }, deps, at, lineCache());
	assert.equal(out.line, "2 300 Ft left for food delivery this week.");
});

test("investing talk, guilt words, questions and long lines are refused", () => {
	const facts = { a: "2300.00" };
	assert.equal(okLine("2 300 Ft left; consider investing it.", facts), false);
	assert.equal(okLine("Feeling guilty about 2 300 Ft?", facts), false);
	assert.equal(okLine("Have 2 300 Ft left?", facts), false);
	assert.equal(okLine("x".repeat(121), facts), false);
	assert.equal(okLine("2 300 Ft left this week.", facts), true);
});

test("with the AI off the model is never asked and the rules answer", async () => {
	const { calls, deps } = fakes({ aiOn: async () => false });
	const out = await moosaLine("u1", { screen: "goals" }, deps, at, lineCache());
	assert.equal(calls.asked.length, 0);
	assert.equal(
		out.line,
		"Food delivery is closest to its limit, with 2 300 Ft left this week.",
	);
});

test("a model failure or a null answer falls back to the rules", async () => {
	for (const ask of [
		async () => null,
		async () => ({ line: null }),
		async () => {
			throw new Error("boom");
		},
	]) {
		const { deps } = fakes({ ask });
		const out = await moosaLine(
			"u1",
			{ screen: "week" },
			deps,
			at,
			lineCache(),
		);
		assert.equal(out.line, "2 300 Ft left for food delivery this week.");
	}
});

test("the user's own purchase is resolved; a foreign one says nothing", async () => {
	const own = fakes({ aiOn: async () => false });
	const mine = await moosaLine("u1", viewWolt, own.deps, at, lineCache());
	assert.match(mine.line ?? "", /counts toward your food delivery limit/);

	const looked: [string, string][] = [];
	const { calls, deps } = fakes({
		findPurchase: async (u, id) => {
			looked.push([u, id]);
			return null;
		},
	});
	const out = await moosaLine(
		"u1",
		{ screen: "purchase", transactionId: OTHER_ID },
		deps,
		at,
		lineCache(),
	);
	assert.deepEqual(looked, [["u1", OTHER_ID]]);
	assert.equal(out.line, null);
	assert.equal(out.key, lineKey("purchase", null));
	assert.equal(calls.asked.length, 0);
});

test("the line is cached per user, screen and item for 30 minutes", async () => {
	const cache = lineCache();
	const { calls, deps } = fakes();
	const first = await moosaLine("u1", { screen: "today" }, deps, at, cache);
	const again = await moosaLine("u1", { screen: "today" }, deps, at, cache);
	assert.deepEqual(again, first);
	assert.equal(calls.loads, 1);
	assert.equal(calls.asked.length, 1);

	await moosaLine("u1", { screen: "money" }, deps, at, cache);
	await moosaLine("u2", { screen: "today" }, deps, at, cache);
	assert.equal(calls.loads, 3);

	const later = new Date(at.getTime() + LINE_TTL_MS + 1);
	await moosaLine("u1", { screen: "today" }, deps, later, cache);
	assert.equal(calls.loads, 4);
});

test("the cache prunes to its size and a failed load is not cached", async () => {
	const cache = lineCache(LINE_TTL_MS, 2);
	const v = { line: null, key: "k" };
	cache.set("a", v, 0);
	cache.set("b", v, 0);
	cache.set("c", v, 0);
	assert.equal(cache.size(), 2);
	assert.equal(cache.get("a", 0), undefined);

	const fresh = lineCache();
	let loads = 0;
	const { deps } = fakes({
		loadPack: async () => {
			loads++;
			throw new Error("db down");
		},
	});
	const out = await moosaLine("u1", { screen: "today" }, deps, at, fresh);
	assert.equal(out.line, null);
	await moosaLine("u1", { screen: "today" }, deps, at, fresh);
	assert.equal(loads, 2);
});

test("the key is stable for the same line and differs for another", () => {
	assert.equal(lineKey("today", "a"), lineKey("today", "a"));
	assert.notEqual(lineKey("today", "a"), lineKey("today", "b"));
	assert.notEqual(lineKey("today", "a"), lineKey("money", "a"));
	assert.ok(lineKey("today", null).length <= 32);
});

// ---- route --------------------------------------------------------------

const seen: { userId: string; q: unknown }[] = [];
const app = moosaLineRoute(
	async (userId, q) => {
		seen.push({ userId, q });
		return { line: "2 300 Ft left for food delivery this week.", key: "abc" };
	},
	async (h) => h.get("x-user") ?? undefined,
);

test("GET /moosa-line: 401 signed out, before validation", async () => {
	assert.equal((await app.request("/?screen=today")).status, 401);
	assert.equal((await app.request("/?screen=nope")).status, 401);
});

test("GET /moosa-line: 400 on a bad screen, id or date", async () => {
	const h = { headers: { "x-user": "u1" } };
	assert.equal((await app.request("/", h)).status, 400);
	assert.equal((await app.request("/?screen=nope", h)).status, 400);
	assert.equal(
		(await app.request("/?screen=purchase&transactionId=x", h)).status,
		400,
	);
	assert.equal((await app.request("/?screen=day&date=5 Dec", h)).status, 400);
});

test("GET /moosa-line: 200 with the line for the signed-in user", async () => {
	seen.length = 0;
	const res = await app.request(
		`/?screen=purchase&transactionId=${WOLT_ID}&date=2026-12-04`,
		{ headers: { "x-user": "u1" } },
	);
	assert.equal(res.status, 200);
	const body = moosaLineSchema.parse(await res.json());
	assert.equal(body.key, "abc");
	assert.deepEqual(seen, [
		{
			userId: "u1",
			q: { screen: "purchase", transactionId: WOLT_ID, date: "2026-12-04" },
		},
	]);
});

// #270: Money shows one per-day figure. The dock line uses safe to spend, the
// same number Goals and Today show, and never the budget's per-day amount.
const SAFE: SafeToSpend = {
	perDay: { amount: "4225.00", currency: "HUF" },
	left: { amount: "92960.00", currency: "HUF" },
	days: 22,
	until: "2026-12-28T00:00:00.000Z",
	untilPayday: true,
	parts: [],
};

test("Money's dock line is safe to spend, the same figure as Goals", async () => {
	const { deps } = fakes({ aiOn: async () => false, safe: async () => SAFE });
	const out = await moosaLine("u1", { screen: "money" }, deps, at, lineCache());
	assert.equal(
		out.line,
		"About 4 225 Ft a day is safe to spend for the 22 days until payday.",
	);
	assert.equal(safeLine(SAFE), out.line);
});

test("the model can't name the budget's per-day amount on Money once there is a balance", async () => {
	const asked: Record<string, unknown>[] = [];
	const { deps } = fakes({
		safe: async () => SAFE,
		ask: async (input) => {
			asked.push(input);
			return {
				line: "About 1 000 Ft a day keeps you inside this month's budget.",
			};
		},
	});
	const out = await moosaLine("u1", { screen: "money" }, deps, at, lineCache());
	const derived = asked[0]?.derived as Record<string, unknown>;
	assert.equal(derived.monthPerDayLeft, undefined);
	assert.deepEqual(derived.safePerDay, SAFE.perDay);
	// "1 000" is not in the facts any more, so the guard falls back to the rules.
	assert.equal(
		out.line,
		"About 4 225 Ft a day is safe to spend for the 22 days until payday.",
	);
});

test("without a balance, Money keeps the budget line", async () => {
	const { deps } = fakes({ aiOn: async () => false });
	const out = await moosaLine("u1", { screen: "money" }, deps, at, lineCache());
	assert.equal(
		out.line,
		"About 1 000 Ft a day keeps you inside this month's budget for the 26 days left.",
	);
});

test("safe to spend below zero is said gently", () => {
	assert.equal(
		safeLine({ ...SAFE, perDay: { amount: "-120.00", currency: "HUF" } }),
		"Bills and saving need more than your balance until payday; Goals shows how.",
	);
	const input = { derived: { monthPerDayLeft: { amount: "1000.00" } } };
	assert.equal(withSafe(input, null), input);
});
