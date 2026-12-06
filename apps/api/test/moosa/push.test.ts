import assert from "node:assert/strict";
import { test } from "node:test";
import { MOOSA_SENDER_ID, type MoosaMessage } from "@moosa/shared";
import { moosaPostSend, pushNudge, pushToUser } from "../../src/lib/moosa/push";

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
		pending: async () => false,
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

test("pushNudge says which screen a tap opens", async () => {
	let body: { data: unknown }[] = [];
	await pushNudge("u", message, {
		pending: async () => false,
		tokens: async () => ["t1"],
		fetch: (async (_url: unknown, init: RequestInit) => {
			body = JSON.parse(init.body as string);
			return new Response("{}");
		}) as typeof fetch,
	});
	assert.deepEqual(body[0].data, {
		type: "nudge",
		messageId: message.id,
		category: null,
	});
});

test("pushToUser sends in batches of 100 and drops the right token", async () => {
	const sizes: number[] = [];
	const dropped: string[] = [];
	const tokens = Array.from({ length: 205 }, (_, i) => `t${i}`);
	const devices = await pushToUser(
		"u",
		{ body: "b", data: {} },
		{
			pending: async () => false,
			tokens: async () => tokens,
			fetch: (async (_url: unknown, init: RequestInit) => {
				const batch = JSON.parse(init.body as string) as unknown[];
				sizes.push(batch.length);
				return new Response(
					JSON.stringify({
						data: batch.map((_, i) =>
							i === 1
								? { status: "error", details: { error: "DeviceNotRegistered" } }
								: { status: "ok" },
						),
					}),
				);
			}) as typeof fetch,
			dropToken: async (t) => {
				dropped.push(t);
			},
		},
	);
	assert.equal(devices, 205);
	assert.deepEqual(sizes, [100, 100, 5]);
	assert.deepEqual(dropped, ["t1", "t101", "t201"]);
});

const TX = "22222222-2222-4222-8222-222222222222";
const PATTERN = "33333333-3333-4333-8333-333333333333";

type Deps = NonNullable<Parameters<typeof moosaPostSend>[1]>;
type Row = NonNullable<Awaited<ReturnType<NonNullable<Deps["rowOf"]>>>>;

/** Runs the hook for one stored message and records what it did. */
async function run(
	kind: MoosaMessage["kind"],
	trigger: Row["trigger"],
	decision: Row["decision"] = null,
	over: Deps = {},
) {
	const notified: unknown[] = [];
	const direct: unknown[] = [];
	await moosaPostSend(ctx(JSON.stringify({ ...message, kind })), {
		rowOf: async () => ({ userId: "u", trigger, decision }),
		fixedCost: async () => false,
		notify: async (userId, event, opts) => {
			notified.push({ userId, ...event, ...opts });
			return { sent: true, devices: 1 };
		},
		push: async (userId, _message, _deps, data) => {
			direct.push({ userId, data });
		},
		...over,
	});
	return { notified, direct };
}

const event = (type: string, key: string, data: object) => ({
	userId: "u",
	type,
	key,
	body: message.body,
	data: { type, ...data },
});

test("a purchase message is pushed through notify, keyed by the transaction", async () => {
	const r = await run("purchase", { type: "purchase", transactionId: TX });
	assert.deepEqual(r.notified, [event("purchase", TX, { transactionId: TX })]);
	assert.deepEqual(r.direct, []);
});

test("a fixed cost is not pushed", async () => {
	const r = await run(
		"purchase",
		{ type: "purchase", transactionId: TX },
		null,
		{ fixedCost: async () => true },
	);
	assert.deepEqual(r, { notified: [], direct: [] });
});

test("a pattern nudge carries its pattern and category, once a day", async () => {
	const r = await run(
		"nudge",
		{ type: "pattern", patternId: PATTERN, day: "2026-12-07" },
		{ outcome: "fast_food" },
	);
	assert.deepEqual(r.notified, [
		event("pattern", `${PATTERN}:2026-12-07`, {
			messageId: message.id,
			patternId: PATTERN,
			category: "fast_food",
		}),
	]);
});

test("any other nudge goes through notify, keyed by the message", async () => {
	for (const [decision, category] of [
		[{ outcome: "coffee" }, "coffee"],
		[{ outcome: null }, null],
		[null, null],
	] as const) {
		const r = await run("nudge", { type: "open" }, decision);
		assert.deepEqual(r.notified, [
			event("nudge", message.id, { messageId: message.id, category }),
		]);
		assert.deepEqual(r.direct, []);
	}
});

test("a demo nudge is pushed at once, past every rule", async () => {
	const r = await run(
		"nudge",
		{ type: "demo", at: "2026-12-01T22:30:00.000Z", forced: true },
		{ outcome: "fast_food" },
	);
	assert.deepEqual(r.notified, []);
	assert.deepEqual(r.direct, [
		{
			userId: "u",
			data: { type: "nudge", messageId: message.id, category: "fast_food" },
		},
	]);
});

test("moosaPostSend ignores other messages, other senders and unknown ids", async () => {
	let touched = 0;
	const deps: Deps = {
		rowOf: async () => null,
		notify: async () => {
			touched++;
			return { sent: true, devices: 1 };
		},
		push: async () => {
			touched++;
		},
	};
	await moosaPostSend(ctx(JSON.stringify(message)), deps);
	const found: Deps = {
		...deps,
		rowOf: async () => ({
			userId: "u",
			trigger: { type: "open" },
			decision: null,
		}),
	};
	await moosaPostSend(
		ctx(JSON.stringify({ ...message, kind: "pause" })),
		found,
	);
	await moosaPostSend(
		ctx(JSON.stringify({ roomId: "x", senderId: "a", seq: 1 }), "system"),
		found,
	);
	await moosaPostSend(ctx("not json"), found);
	assert.equal(touched, 0);
});
