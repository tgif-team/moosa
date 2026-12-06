import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { daysResponseSchema, sourceGiftsResponseSchema } from "@moosa/shared";
import type { DaysService } from "../../src/lib/days/service";

process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";
const { daysRoute } = await import("../../src/routes/days");

const calls: { user: string; query: { to?: string; count: number } }[] = [];
let fail = false;
const service = {
	async days(user: string, query: { to?: string; count: number }) {
		if (fail) throw new Error("secret event title: Therapy");
		calls.push({ user, query });
		return {
			days: [],
			comparisons: [],
			calendar: false,
			firstDay: null,
			more: false,
		};
	},
	async sources(user: string) {
		return {
			sources: [
				{
					source: "calendar" as const,
					items: 0,
					from: null,
					to: null,
					patterns: [],
					comparisons: 0,
					line: `for ${user}`,
				},
			],
		};
	},
} as unknown as DaysService;

// The test's stand-in for the session: the header names the user.
const app = daysRoute(service, async (h) => h.get("x-user") ?? undefined);
const get = (path: string, user = "a") =>
	app.request(path, { headers: user ? { "x-user": user } : {} });

test("signed out gets 401, even with a bad query", async () => {
	assert.equal((await get("/", "")).status, 401);
	assert.equal((await get("/?count=0&to=nope", "")).status, 401);
	assert.equal((await get("/sources", "")).status, 401);
	assert.equal(calls.length, 0);
});

test("list: 200, the query reaches the service with its defaults", async () => {
	const res = await get("/?to=2026-12-01&count=3");
	assert.equal(res.status, 200);
	daysResponseSchema.parse(await res.json());
	assert.deepEqual(calls.pop(), {
		user: "a",
		query: { to: "2026-12-01", count: 3 },
	});

	await get("/", "b");
	assert.deepEqual(calls.pop(), { user: "b", query: { count: 14 } });
});

test("list: count 1 and 31 are fine, 0, 32 and words are not", async () => {
	assert.equal((await get("/?count=1")).status, 200);
	assert.equal((await get("/?count=31")).status, 200);
	calls.length = 0;
	for (const q of ["count=0", "count=32", "count=-1", "count=x", "count=1.5"])
		assert.equal((await get(`/?${q}`)).status, 400, q);
	assert.equal(calls.length, 0);
});

test("list: a bad date is 400", async () => {
	for (const to of ["yesterday", "2026-13-01", "2026-12-32", "01-12-2026"])
		assert.equal((await get(`/?to=${to}`)).status, 400, to);
	assert.equal(calls.length, 0);
});

test("sources: 200 for the signed-in user", async () => {
	const res = await get("/sources", "c");
	assert.equal(res.status, 200);
	const body = sourceGiftsResponseSchema.parse(await res.json());
	assert.equal(body.sources[0]?.line, "for c");
});

test("a failing service is a 500 that does not quote the error", async () => {
	fail = true;
	const res = await get("/");
	fail = false;
	assert.equal(res.status, 500);
	const text = await res.text();
	assert.doesNotMatch(text, /Therapy|secret/);
	assert.deepEqual(JSON.parse(text), {
		error: "Your days could not be loaded.",
	});
});

/* Day plans (#268): the routes hand the right things to the plan functions. */

const planCalls: unknown[][] = [];
const fakePlan = (date: string) => ({
	date,
	when: "ahead",
	set: true,
	items: [],
	rest: { amount: "0", currency: "HUF" },
	expected: { amount: "0", currency: "HUF" },
	room: null,
	goals: [],
	suggestion: null,
	intentions: [],
	spent: null,
	conclusion: null,
	told: [],
});
const { PlanError } = await import("../../src/lib/days/plan");
const record =
	(name: string) =>
	async (...args: unknown[]) => {
		planCalls.push([name, ...args]);
		if (args[1] === "2026-12-31") throw new PlanError(400, "Too far ahead.");
		return fakePlan(args[1] as string) as never;
	};
const planApp = daysRoute(service, async (h) => h.get("x-user") ?? undefined, {
	read: record("read"),
	set: record("set"),
	setItem: record("setItem"),
	removeItem: record("removeItem"),
	addSpend: record("addSpend"),
	answer: record("answer"),
} as never);
const send = (method: string, path: string, body?: unknown, user = "a") =>
	planApp.request(path, {
		method,
		headers: {
			...(user ? { "x-user": user } : {}),
			"Content-Type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});

test("plan routes: each reaches its function with the user and the input", async () => {
	const D = "2026-12-08";
	assert.equal((await send("GET", `/plan/${D}`)).status, 200);
	assert.equal((await send("POST", `/plan/${D}`, {})).status, 200);
	assert.equal(
		(await send("PATCH", `/plan/${D}/items/event:x`, { expected: 5000 }))
			.status,
		200,
	);
	assert.equal(
		(await send("PATCH", `/plan/${D}/items/i1`, { expected: null })).status,
		200,
	);
	assert.equal((await send("DELETE", `/plan/${D}/items/i1`)).status, 200);
	assert.equal(
		(await send("POST", `/plan/${D}/spend`, { title: "Lunch", expected: 2500 }))
			.status,
		200,
	);
	assert.equal(
		(
			await send("POST", `/plan/${D}/suggestion`, {
				id: "add:pack_lunch",
				answer: "skipped",
			})
		).status,
		200,
	);
	assert.deepEqual(planCalls, [
		["read", "a", D],
		["set", "a", D],
		["setItem", "a", D, "event:x", 5000],
		["setItem", "a", D, "i1", null],
		["removeItem", "a", D, "i1"],
		["addSpend", "a", D, { title: "Lunch", expected: 2500 }],
		["answer", "a", D, { id: "add:pack_lunch", answer: "skipped" }],
	]);
});

test("plan routes: signed out 401, bad input 400, plan errors keep their status", async () => {
	planCalls.length = 0;
	assert.equal(
		(await send("GET", "/plan/2026-12-08", undefined, "")).status,
		401,
	);
	assert.equal((await send("GET", "/plan/tomorrow")).status, 400);
	assert.equal((await send("POST", "/plan/2026-12-08", { x: 1 })).status, 400);
	assert.equal(
		(await send("PATCH", "/plan/2026-12-08/items/i1", { expected: -1 })).status,
		400,
	);
	assert.equal(
		(await send("POST", "/plan/2026-12-08/spend", { title: "", expected: 1 }))
			.status,
		400,
	);
	assert.equal(
		(
			await send("POST", "/plan/2026-12-08/suggestion", {
				id: "x",
				answer: "maybe",
			})
		).status,
		400,
	);
	assert.equal(planCalls.length, 0);
	const far = await send("GET", "/plan/2026-12-31");
	assert.equal(far.status, 400);
	assert.deepEqual(await far.json(), { error: "Too far ahead." });
});
