import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOSA_SENDER_ID, type MoosaMessage } from "@moosa/shared";
import { moosaPostSend, pushNudge } from "../../src/lib/moosa/push";

const message: MoosaMessage = {
	v: 1,
	id: "11111111-1111-4111-8111-111111111111",
	kind: "nudge",
	body: "hold on a second",
	goalWords: null,
	evidence: null,
	createdAt: "2026-12-01T16:15:00.000Z",
};

const ctx = (content: string, senderUserId = MOOSA_SENDER_ID) => ({
	roomId: "r",
	seq: 1,
	time: "2026-12-01T17:15:00+01:00",
	content,
	senderUserId,
});

test("pushNudge sends one batch and drops unregistered tokens", async () => {
	const calls: { url: unknown; init: RequestInit }[] = [];
	const dropped: string[] = [];
	const fakeFetch = (async (url: unknown, init: RequestInit) => {
		calls.push({ url, init });
		return new Response(
			JSON.stringify({
				data: [
					{ status: "ok" },
					{ status: "error", details: { error: "DeviceNotRegistered" } },
				],
			}),
		);
	}) as typeof fetch;
	await pushNudge("u", message, {
		tokens: async () => ["t1", "t2"],
		fetch: fakeFetch,
		dropToken: async (t) => {
			dropped.push(t);
		},
	});
	assert.equal(calls.length, 1);
	assert.equal(calls[0].url, "https://exp.host/--/api/v2/push/send");
	const body = JSON.parse(calls[0].init.body as string);
	assert.equal(body.length, 2);
	assert.equal(body[0].title, "Moosa");
	assert.deepEqual(dropped, ["t2"]);
});

test("pushNudge without tokens does not fetch", async () => {
	let called = false;
	await pushNudge("u", message, {
		tokens: async () => [],
		fetch: (async () => {
			called = true;
			return new Response("{}");
		}) as typeof fetch,
	});
	assert.equal(called, false);
});

test("pushNudge swallows fetch errors", async () => {
	await pushNudge("u", message, {
		tokens: async () => ["t1"],
		fetch: (async () => {
			throw new Error("boom");
		}) as typeof fetch,
	});
});

test("moosaPostSend pushes only moosa nudges", async () => {
	let pushed = 0;
	const deps = {
		ownerOf: async () => "u",
		push: async () => {
			pushed++;
		},
	};
	await moosaPostSend(ctx(JSON.stringify(message)), deps);
	assert.equal(pushed, 1);
	await moosaPostSend(ctx(JSON.stringify({ ...message, kind: "pause" })), deps);
	await moosaPostSend(
		ctx(JSON.stringify({ roomId: "x", senderId: "a", seq: 1 }), "system"),
		deps,
	);
	await moosaPostSend(ctx("not json"), deps);
	assert.equal(pushed, 1);
});
