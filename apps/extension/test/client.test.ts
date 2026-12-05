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
(globalThis as unknown as { chrome: unknown }).chrome = {
	storage: { local, sync: local },
};

let calls: { url: string; init: RequestInit }[] = [];
let respond: () => Promise<Response> = async () => new Response("{}");
globalThis.fetch = (async (url: string | URL, init: RequestInit) => {
	calls.push({ url: String(url), init });
	return respond();
}) as typeof fetch;

const { ApiError, createPurchaseCheck, signIn, signOut } = await import(
	"../src/api/client"
);
const { getSession, saveSession } = await import("../src/session");

const settings = {
	enabled: true,
	apiBaseUrl: "https://api.test",
	mockMode: false,
};
const body = { pageTitle: "t", items: [] } as never;
const session = {
	token: "t1",
	email: "a@b.c",
	name: "A",
	apiBaseUrl: "https://api.test",
};
const ok = {
	checkId: "c",
	alignment: "neutral",
	question: "q",
	goalWords: null,
};
const json = (data: unknown, status = 200, headers: HeadersInit = {}) =>
	new Response(JSON.stringify(data), { status, headers });

beforeEach(() => {
	store.clear();
	calls = [];
	respond = async () => json(ok);
});

describe("extension client", () => {
	it("signed out rejects without fetch", async () => {
		await assert.rejects(
			createPurchaseCheck(settings, body),
			(e: { status: number }) => e instanceof ApiError && e.status === 401,
		);
		assert.equal(calls.length, 0);
	});

	it("sends the bearer token", async () => {
		await saveSession(session);
		await createPurchaseCheck(settings, body);
		const headers = calls[0]?.init.headers as Record<string, string>;
		assert.equal(headers.authorization, "Bearer t1");
	});

	it("ignores a session for another api", async () => {
		await saveSession({ ...session, apiBaseUrl: "https://other.test" });
		await assert.rejects(createPurchaseCheck(settings, body));
		assert.equal(calls.length, 0);
	});

	it("signIn stores the header token", async () => {
		respond = async () =>
			json({ token: "body", user: { email: "a@b.c", name: "A" } }, 200, {
				"set-auth-token": "hdr",
			});
		const s = await signIn(settings, "a@b.c", "pw");
		assert.equal(s.token, "hdr");
		assert.equal((await getSession())?.token, "hdr");
	});

	it("signIn falls back to json.token", async () => {
		respond = async () =>
			json({ token: "body", user: { email: "a@b.c", name: "A" } });
		assert.equal((await signIn(settings, "a@b.c", "pw")).token, "body");
	});

	it("signIn failure throws the server message", async () => {
		respond = async () => json({ message: "bad creds" }, 401);
		await assert.rejects(
			signIn(settings, "a@b.c", "pw"),
			(e: Error) => e instanceof ApiError && e.message === "bad creds",
		);
		assert.equal(await getSession(), null);
	});

	it("401 clears the session", async () => {
		await saveSession(session);
		respond = async () => json({}, 401);
		await assert.rejects(createPurchaseCheck(settings, body));
		assert.equal(await getSession(), null);
	});

	it("signOut clears even when fetch rejects", async () => {
		await saveSession(session);
		respond = async () => {
			throw new TypeError("offline");
		};
		await signOut(settings);
		assert.equal(await getSession(), null);
	});

	it("mock mode never fetches", async () => {
		await createPurchaseCheck({ ...settings, mockMode: true }, body);
		assert.equal(calls.length, 0);
	});
});
