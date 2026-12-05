import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

const store = new Map<string, unknown>();
const local = {
	get: async (key: string) => (store.has(key) ? { [key]: store.get(key) } : {}),
	set: async (items: Record<string, unknown>) => {
		for (const [k, v] of Object.entries(items)) store.set(k, v);
	},
	remove: async (key: string) => {
		store.delete(key);
	},
};
let syncSettings: Record<string, unknown> = {};
const sync = {
	get: async (defaults: Record<string, unknown>) => ({
		...defaults,
		...syncSettings,
	}),
};
(globalThis as unknown as { chrome: unknown }).chrome = {
	storage: { local, sync },
};

let calls: { url: string; init: RequestInit }[] = [];
let respond: (url: string) => Promise<Response> = async () => json({});
globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
	calls.push({ url: String(url), init });
	return respond(String(url));
}) as typeof fetch;

const {
	FLUSH_ALARM,
	OUTBOX_MAX_AGE_MS,
	OUTBOX_MAX_ITEMS,
	flushOutbox,
	recordOutcome,
} = await import("../src/outbox");
const { getSession, saveSession } = await import("../src/session");

const API = "https://api.test";
const session = { token: "t1", email: "a@b.c", name: "A", apiBaseUrl: API };
const check = { pageTitle: "t", items: [] } as never;
const ok = {
	checkId: "c1",
	alignment: "neutral",
	question: "q",
	goalWords: null,
};
const json = (data: unknown, status = 200) =>
	new Response(JSON.stringify(data), { status });
const outbox = () => (store.get("outbox") as Record<string, unknown>[]) ?? [];
const item = (over: Record<string, unknown> = {}) => ({
	id: crypto.randomUUID(),
	apiBaseUrl: API,
	email: session.email,
	check,
	reason: "r",
	decision: "left",
	createdAt: Date.now(),
	...over,
});
const paths = () => calls.map((c) => new URL(c.url).pathname);

beforeEach(async () => {
	store.clear();
	calls = [];
	syncSettings = { apiBaseUrl: API };
	respond = async (url) =>
		url.endsWith("/api/purchase-check") ? json(ok) : json({}, 201);
	await saveSession(session);
});

describe("outbox", () => {
	it("exports the alarm name", () => {
		assert.equal(FLUSH_ALARM, "moospause-outbox");
	});

	it("signed out stores nothing and calls no fetch", async () => {
		store.delete("session");
		await recordOutcome({ reason: "r", decision: "left", check });
		assert.equal(outbox().length, 0);
		assert.equal(calls.length, 0);
	});

	it("checkId with 201 leaves the outbox empty", async () => {
		await recordOutcome({ checkId: "c1", reason: "r", decision: "left" });
		assert.equal(calls.length, 1);
		assert.equal(outbox().length, 0);
	});

	it("checkId with a network error enqueues", async () => {
		respond = async () => {
			throw new TypeError("offline");
		};
		await recordOutcome({ checkId: "c1", reason: "r", decision: "left" });
		assert.equal(outbox().length, 1);
		assert.equal(outbox()[0]?.checkId, "c1");
	});

	it("checkId with 5xx enqueues, 409 drops", async () => {
		respond = async () => json({}, 503);
		await recordOutcome({ checkId: "c1", reason: "r", decision: "left" });
		assert.equal(outbox().length, 1);
		store.clear();
		await saveSession(session);
		respond = async () => json({}, 409);
		await recordOutcome({ checkId: "c1", reason: "r", decision: "left" });
		assert.equal(outbox().length, 0);
	});

	it("no checkId enqueues with the check", async () => {
		await recordOutcome({ reason: "", decision: "left", check });
		assert.equal(calls.length, 0);
		assert.equal(outbox().length, 1);
		assert.deepEqual(outbox()[0]?.check, check);
	});

	it("flush creates the check then the reflection", async () => {
		store.set("outbox", [item()]);
		await flushOutbox();
		assert.deepEqual(paths(), [
			"/api/purchase-check",
			"/api/purchase-check/c1/reflection",
		]);
		assert.equal(outbox().length, 0);
	});

	it("persists checkId before the reflection so no second check is made", async () => {
		store.set("outbox", [item()]);
		respond = async (url) =>
			url.endsWith("/api/purchase-check") ? json(ok) : json({}, 503);
		await flushOutbox();
		assert.equal(outbox().length, 1);
		assert.equal(outbox()[0]?.checkId, "c1");
		respond = async () => json({}, 201);
		calls = [];
		await flushOutbox();
		assert.deepEqual(paths(), ["/api/purchase-check/c1/reflection"]);
		assert.equal(outbox().length, 0);
	});

	it("network error stops the flush and keeps items", async () => {
		store.set("outbox", [item({ createdAt: 1 + Date.now() - 10 }), item()]);
		respond = async () => {
			throw new TypeError("offline");
		};
		await flushOutbox();
		assert.equal(calls.length, 1);
		assert.equal(outbox().length, 2);
	});

	it("a 409 removes the item", async () => {
		store.set("outbox", [item({ checkId: "c1", check: undefined })]);
		respond = async () => json({}, 409);
		await flushOutbox();
		assert.equal(outbox().length, 0);
	});

	it("a 401 clears that server's items only", async () => {
		store.set("outbox", [
			item(),
			item(),
			item({ apiBaseUrl: "https://other.test" }),
		]);
		respond = async () => json({}, 401);
		await flushOutbox();
		assert.equal(calls.length, 1);
		assert.equal(outbox().length, 1);
		assert.equal(outbox()[0]?.apiBaseUrl, "https://other.test");
		assert.equal(await getSession(), null);
	});

	it("prunes items older than 7 days", async () => {
		store.set("outbox", [
			item({ createdAt: Date.now() - OUTBOX_MAX_AGE_MS - 1000 }),
		]);
		await flushOutbox();
		assert.equal(calls.length, 0);
		assert.equal(outbox().length, 0);
	});

	it("a 51st item drops the oldest", async () => {
		respond = async () => {
			throw new TypeError("offline");
		};
		for (let i = 0; i <= OUTBOX_MAX_ITEMS; i++) {
			await recordOutcome({ reason: `r${i}`, decision: "left", check });
		}
		assert.equal(outbox().length, OUTBOX_MAX_ITEMS);
		assert.equal(outbox()[0]?.reason, "r1");
	});

	it("flush skips items for another apiBaseUrl and keeps them", async () => {
		store.set("outbox", [item({ apiBaseUrl: "https://other.test" })]);
		await flushOutbox();
		assert.equal(calls.length, 0);
		assert.equal(outbox().length, 1);
	});

	it("flush skips another account's items on the same server", async () => {
		store.set("outbox", [item({ email: "a@x" })]);
		await saveSession({ ...session, email: "b@y" });
		await flushOutbox();
		assert.equal(calls.length, 0);
		assert.equal(outbox().length, 1);
	});

	it("a URL switch keeps the other server's items", async () => {
		store.set("outbox", [item(), item({ apiBaseUrl: "https://other.test" })]);
		await flushOutbox();
		assert.equal(outbox().length, 1);
		assert.equal(outbox()[0]?.apiBaseUrl, "https://other.test");
	});
});
