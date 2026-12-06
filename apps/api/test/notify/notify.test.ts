import assert from "node:assert/strict";
import { test } from "node:test";
import type { NotificationType } from "@moosa/shared";
import {
	isQuietHours,
	type Notification,
	type NotifyDeps,
	notify,
} from "../../src/lib/notify/notify";

// Monday 7 Dec 2026, 12:00 in Budapest (UTC+1).
const NOON = new Date("2026-12-07T11:00:00Z");
const ID = "11111111-1111-4111-8111-111111111111";

const events: Record<NotificationType, Notification> = {
	purchase: {
		type: "purchase",
		key: ID,
		body: "b",
		data: { type: "purchase", transactionId: ID },
	},
	pattern: {
		type: "pattern",
		key: `${ID}:2026-12-07`,
		body: "b",
		data: {
			type: "pattern",
			messageId: ID,
			patternId: ID,
			category: "coffee",
		},
	},
	nudge: {
		type: "nudge",
		key: ID,
		body: "b",
		data: { type: "nudge", messageId: ID, category: null },
	},
	"gym-week": {
		type: "gym-week",
		key: "2026-12-07",
		body: "b",
		data: { type: "gym-week", week: "2026-12-07" },
	},
};

type Row = { type: NotificationType; key: string; at: Date };

/** An in-memory stand-in for the log, the switches and the phone. */
function world(over: Partial<NotifyDeps> = {}, log: Row[] = []) {
	const pushed: unknown[] = [];
	const deps: NotifyDeps = {
		pending: async () => false,
		prefs: async () => null,
		devices: async () => 2,
		sentSince: async (_u, types, since) =>
			log
				.filter((r) => types.includes(r.type) && r.at >= since)
				.map((r) => r.at),
		claim: async (_u, type, key, at) => {
			if (log.some((r) => r.type === type && r.key === key)) return false;
			log.push({ type, key, at });
			return true;
		},
		push: async (_u, p) => {
			pushed.push(p);
			return 2;
		},
		...over,
	};
	const send = async (type: NotificationType, now = NOON, key?: string) => {
		const r = await notify(
			"u",
			{ ...events[type], ...(key && { key }) },
			{ now },
			deps,
		);
		return r.sent ? "sent" : r.reason;
	};
	return { deps, pushed, log, send };
}

const rows = (type: NotificationType, n: number, at = NOON): Row[] =>
	Array.from({ length: n }, (_, i) => ({ type, key: `old-${type}-${i}`, at }));

test("an allowed push is claimed, sent with its body and data, and counted", async () => {
	const w = world();
	const r = await notify("u", events.purchase, { now: NOON }, w.deps);
	assert.deepEqual(r, { sent: true, devices: 2 });
	assert.deepEqual(w.pushed, [{ body: "b", data: events.purchase.data }]);
	assert.deepEqual(w.log, [{ type: "purchase", key: ID, at: NOON }]);
});

test("an account waiting for deletion gets nothing, before anything else", async () => {
	const w = world({
		pending: async () => true,
		prefs: async () => ({ purchases: false, headsUps: false, gym: false }),
	});
	assert.equal(await w.send("purchase"), "deletion");
	assert.equal(w.log.length, 0);
});

test("each switch silences its own types only", async () => {
	const on = { purchases: true, headsUps: true, gym: true };
	const cases = [
		["purchases", ["purchase"]],
		["headsUps", ["pattern", "nudge"]],
		["gym", ["gym-week"]],
	] as const;
	for (const [name, silenced] of cases)
		for (const type of Object.keys(events) as NotificationType[]) {
			const w = world({ prefs: async () => ({ ...on, [name]: false }) });
			assert.equal(
				await w.send(type),
				(silenced as readonly string[]).includes(type) ? "off" : "sent",
				`${name} off, ${type}`,
			);
		}
});

test("quiet hours run from 22:00 to 08:00 in Budapest, winter and summer", async () => {
	const quiet = (iso: string) => isQuietHours(new Date(iso));
	assert.equal(quiet("2026-12-07T20:59:00Z"), false, "21:59");
	assert.equal(quiet("2026-12-07T21:00:00Z"), true, "22:00");
	assert.equal(quiet("2026-12-08T06:59:00Z"), true, "07:59");
	assert.equal(quiet("2026-12-08T07:00:00Z"), false, "08:00");
	assert.equal(quiet("2026-06-07T20:00:00Z"), true, "22:00 summer");
	assert.equal(quiet("2026-06-07T06:00:00Z"), false, "08:00 summer");
	const w = world();
	assert.equal(
		await w.send("purchase", new Date("2026-12-07T22:30:00Z")),
		"quiet",
	);
	assert.equal(w.log.length, 0);
});

test("without a device nothing is claimed", async () => {
	const w = world({ devices: async () => 0 });
	assert.equal(await w.send("nudge"), "no_device");
	assert.equal(w.log.length, 0);
});

test("pattern, nudge and gym-week share two a day", async () => {
	const w = world();
	assert.equal(await w.send("pattern"), "sent");
	assert.equal(await w.send("nudge"), "sent");
	for (const type of ["pattern", "nudge", "gym-week"] as const)
		assert.equal(await w.send(type, NOON, "new"), "daily_limit", type);
	assert.equal(await w.send("purchase"), "sent");
	assert.equal(w.pushed.length, 3);
});

test("purchases have their own limit of four", async () => {
	const w = world({}, [...rows("nudge", 2), ...rows("purchase", 3)]);
	assert.equal(await w.send("purchase", NOON, "fourth"), "sent");
	assert.equal(await w.send("purchase", NOON, "fifth"), "daily_limit");
});

test("the limit counts the Budapest day, not the last 24 hours", async () => {
	// 23:30 UTC on the 6th is 00:30 on the 7th in Budapest: today.
	const today = world({}, rows("nudge", 2, new Date("2026-12-06T23:30:00Z")));
	assert.equal(await today.send("nudge"), "daily_limit");
	// 22:30 UTC on the 6th is 23:30 on the 6th: yesterday.
	const before = world({}, rows("nudge", 2, new Date("2026-12-06T22:30:00Z")));
	assert.equal(await before.send("nudge"), "sent");
});

test("the same type and key is sent once", async () => {
	const w = world();
	assert.equal(await w.send("purchase"), "sent");
	assert.equal(await w.send("purchase"), "duplicate");
	assert.equal(w.pushed.length, 1);
});

test("notify never throws, and a send that reached nothing says so", async () => {
	const boom = async () => {
		throw new Error("db");
	};
	for (const over of [
		{ pending: boom },
		{ prefs: boom },
		{ claim: boom },
		{ push: boom },
		{ push: async () => 0 },
	])
		assert.equal(await world(over).send("nudge"), "no_device");
});
