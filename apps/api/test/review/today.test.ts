import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { reviewTodayResponseSchema } from "@moosa/shared";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
process.env.DOTWIRE_PRIVATE_KEY_PEM = generateKeyPairSync("slh-dsa-sha2-256s")
	.privateKey.export({ type: "pkcs8", format: "pem" })
	.toString();
process.env.DOTWIRE_URL ??= "http://localhost:1";
process.env.DOTWIRE_ISSUER ??= "test";
process.env.DOTWIRE_AUDIENCE ??= "test";
process.env.DOTWIRE_KEY_ID ??= "test";
process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-00";

const { db, eq, reviewCache, sql, transactions, user } = await import(
	"@moosa/db"
);
const { app } = await import("../../src/app");
const { cachedRows, getTodayReview, storeDays } = await import(
	"../../src/lib/review/service"
);
const { todayIn } = await import("../../src/lib/review/dates");
const { addDays } = await import("../../src/lib/score/util");
const { EXCEPTION_TASK } = await import("../../src/lib/review/exception-ai");
const { GOAL_MATCH_TASK } = await import("../../src/lib/review/goal-ai");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

const email = `test-today-${randomUUID()}@example.test`;
let ME = "";
let token = "";
const now = new Date();
const today = todayIn(now);
const yesterday = addDays(today, -1);

before(async () => {
	if (!online) return;
	const res = await app.request("/api/auth/sign-up/email", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "moosa://" },
		body: JSON.stringify({
			email,
			password: randomUUID(),
			name: "Today test",
		}),
	});
	assert.equal(res.status, 200, await res.clone().text());
	token = res.headers.get("set-auth-token") ?? "";
	ME = ((await res.json()) as { user: { id: string } }).user.id;
	const rows: (typeof transactions.$inferInsert)[] = [];
	for (let i = 0; i <= 40; i++) {
		const d = addDays(today, -i);
		rows.push({
			userId: ME,
			amount: "2400",
			currency: "HUF",
			merchantRaw: "LIDL",
			merchantName: "Lidl",
			category: "groceries",
			occurredAt: new Date(`${d}T11:00:00Z`),
			source: "seed",
		});
	}
	await db.insert(transactions).values(rows);
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

type Stub = {
	insightCalls: number;
	onFirstInsight?: () => Promise<void>;
	restore: () => void;
};

function stubModel(mode: "answer" | "hang" | "throw"): Stub {
	const realFetch = globalThis.fetch;
	const realKey = process.env.MISTRAL_API_KEY;
	process.env.MISTRAL_API_KEY = "test-key";
	const stub: Stub = {
		insightCalls: 0,
		restore: () => {
			globalThis.fetch = realFetch;
			if (realKey === undefined) delete process.env.MISTRAL_API_KEY;
			else process.env.MISTRAL_API_KEY = realKey;
		},
	};
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		if (mode === "hang") return new Promise<Response>(() => {});
		if (mode === "throw") throw new Error("model down");
		const body = JSON.parse(String(init?.body)) as {
			messages: { role: string; content: string }[];
		};
		const system = body.messages[0]?.content ?? "";
		const input = JSON.parse(body.messages[1]?.content ?? "{}") as Record<
			string,
			unknown
		>;
		let content: unknown;
		if (system.includes(GOAL_MATCH_TASK)) content = { decisions: [] };
		else if (system.includes(EXCEPTION_TASK))
			content = {
				events: ((input.titles as { ref: string }[] | undefined) ?? []).map(
					(t) => ({ ref: t.ref, kind: "none" }),
				),
			};
		else {
			stub.insightCalls++;
			if (stub.insightCalls === 1) await stub.onFirstInsight?.();
			// The engine's own draft passes the guard whatever the day holds.
			content = { insight: String(input.draft) };
		}
		return new Response(
			JSON.stringify({
				choices: [{ message: { content: JSON.stringify(content) } }],
			}),
			{ status: 200 },
		);
	}) as typeof fetch;
	return stub;
}

const llmRows = async () =>
	(await db.select().from(reviewCache).where(eq(reviewCache.userId, ME)))
		.filter((r) => r.insightSource === "llm")
		.map((r) => r.date)
		.sort();

const clearCache = () =>
	db.delete(reviewCache).where(eq(reviewCache.userId, ME));

test("answers without waiting for the model", { skip }, async () => {
	await clearCache();
	const stub = stubModel("hang");
	try {
		let bg: Promise<void> | undefined;
		const started = Date.now();
		const out = await getTodayReview(ME, today, now, {
			onBackground: (p) => {
				bg = p;
			},
		});
		assert.ok(Date.now() - started < 1500);
		assert.equal(out.range.length, 28);
		assert.equal(out.days.length, 7);
		assert.equal(out.days.at(-1)?.date, today);
		assert.ok(out.days.every((d) => Array.isArray(d.timeline)));
		assert.equal(out.range.at(-1)?.score, out.days.at(-1)?.score);
		assert.ok(bg);
		await bg;
	} finally {
		stub.restore();
	}
});

test("the background stores the AI insight once and sends one refresh", {
	skip,
}, async () => {
	await clearCache();
	const stub = stubModel("answer");
	try {
		const delivered: string[] = [];
		const run = async () => {
			let bg: Promise<void> | undefined;
			await getTodayReview(ME, today, now, {
				onBackground: (p) => {
					bg = p;
				},
				deliver: async (id) => {
					delivered.push(id);
				},
			});
			await bg;
			await new Promise((r) => setImmediate(r));
		};
		await run();
		assert.deepEqual(await llmRows(), [yesterday, today].sort());
		assert.equal(stub.insightCalls, 2);
		assert.deepEqual(delivered, [ME]);
		await run();
		assert.equal(stub.insightCalls, 2);
		assert.deepEqual(delivered, [ME]);
	} finally {
		stub.restore();
	}
});

test("two quick opens run one background", { skip }, async () => {
	await clearCache();
	const stub = stubModel("answer");
	try {
		const bgs: Promise<void>[] = [];
		const open = () =>
			getTodayReview(ME, today, now, {
				onBackground: (p) => {
					bgs.push(p);
				},
				deliver: async () => {},
			});
		await Promise.all([open(), open()]);
		await Promise.all(bgs);
		assert.equal(stub.insightCalls, 2, `${stub.insightCalls} insight calls`);
	} finally {
		stub.restore();
	}
});

test("a failing background does not reject", { skip }, async () => {
	await clearCache();
	const stub = stubModel("throw");
	try {
		let bg: Promise<void> | undefined;
		const out = await getTodayReview(ME, today, now, {
			onBackground: (p) => {
				bg = p;
			},
			deliver: async () => {},
		});
		assert.equal(out.days.length, 7);
		await assert.doesNotReject(async () => bg);
	} finally {
		stub.restore();
	}
});

test("the background skips the insight upgrade for a future day", {
	skip,
}, async () => {
	await clearCache();
	const stub = stubModel("answer");
	try {
		const future = addDays(today, 1);
		let bg: Promise<void> | undefined;
		await getTodayReview(ME, future, now, {
			onBackground: (p) => {
				bg = p;
			},
			deliver: async () => {},
		});
		await bg;
		assert.equal(stub.insightCalls, 1, `${stub.insightCalls} insight calls`);
		assert.deepEqual(await llmRows(), [today]);
	} finally {
		stub.restore();
	}
});

test("a stale background run does not overwrite a newer row", {
	skip,
}, async () => {
	await clearCache();
	const stub = stubModel("answer");
	const open = yesterday;
	const first = addDays(open, -1);
	try {
		stub.onFirstInsight = async () => {
			const rows = await cachedRows(ME, first, first);
			const row = rows.get(first);
			assert.ok(row);
			await storeDays(ME, [
				{
					date: first,
					fingerprint: "newer-fingerprint",
					review: row.review as never,
					insightSource: "rules",
				},
			]);
		};
		let bg: Promise<void> | undefined;
		await getTodayReview(ME, open, now, {
			onBackground: (p) => {
				bg = p;
			},
			deliver: async () => {},
		});
		await bg;
		const row = (await cachedRows(ME, first, first)).get(first);
		assert.equal(row?.fingerprint, "newer-fingerprint");
		assert.equal(row?.insightSource, "rules");
	} finally {
		stub.restore();
	}
});

test("GET /api/review/today over the app", { skip }, async () => {
	const stub = stubModel("hang");
	try {
		const get = (path: string, signedIn = true) =>
			app.request(path, {
				headers: signedIn ? { authorization: `Bearer ${token}` } : {},
			});
		assert.equal(
			(await get(`/api/review/today?date=${today}`, false)).status,
			401,
		);
		assert.equal((await get("/api/review/today?date=nope")).status, 400);
		assert.equal(
			(await get(`/api/review/today?date=${addDays(today, 3)}`)).status,
			400,
		);
		assert.equal(
			(await get(`/api/review/today?date=${addDays(today, 2)}`)).status,
			400,
		);
		const res = await get(`/api/review/today?date=${today}`);
		assert.equal(res.status, 200);
		assert.match(
			res.headers.get("x-review-cache") ?? "",
			/^hits=\d+; misses=\d+$/,
		);
		const body = reviewTodayResponseSchema.parse(await res.json());
		assert.equal(body.range.length, 28);
		assert.equal(body.days.length, 7);
	} finally {
		stub.restore();
	}
});

test("a client one day ahead of the server still gets a window", {
	skip,
}, async () => {
	const stub = stubModel("hang");
	try {
		const tomorrow = addDays(today, 1);
		const res = await app.request(`/api/review/today?date=${tomorrow}`, {
			headers: { authorization: `Bearer ${token}` },
		});
		assert.equal(res.status, 200, await res.clone().text());
		const body = reviewTodayResponseSchema.parse(await res.json());
		assert.equal(body.range.length, 28);
		assert.equal(body.days.length, 7);
		assert.equal(body.days.at(-1)?.date, tomorrow);
	} finally {
		stub.restore();
	}
});
