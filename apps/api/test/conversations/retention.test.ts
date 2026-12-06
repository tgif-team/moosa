import assert from "node:assert/strict";
import { test } from "node:test";
import { expiredIds, type Kept } from "../../src/lib/conversations/retention";
import { sweepConversations } from "../../src/lib/conversations/schedule";
import { pruneConversations } from "../../src/lib/conversations/store";

const now = new Date("2026-12-06T12:00:00.000Z");
const DAY = 86_400_000;
const daysAgo = (d: number) => new Date(now.getTime() - d * DAY);
const row = (id: string, ageDays: number): Kept => ({
	id,
	createdAt: daysAgo(ageDays + 1),
	lastAt: daysAgo(ageDays),
});
const sorted = (ids: string[]) => [...ids].sort();

test("12 conversations all older than 14 days: the 2 oldest expire", () => {
	const rows = Array.from({ length: 12 }, (_, i) => row(`c${i}`, 20 + i));
	// c0 is the newest (20 days), c11 the oldest (31 days)
	assert.deepEqual(sorted(expiredIds(rows, now)), ["c10", "c11"]);
});

test("15 conversations all within 14 days: none expire", () => {
	const rows = Array.from({ length: 15 }, (_, i) => row(`c${i}`, i * 0.9));
	assert.deepEqual(expiredIds(rows, now), []);
});

test("10 or fewer old conversations are all kept", () => {
	const rows = Array.from({ length: 10 }, (_, i) => row(`c${i}`, 30 + i));
	assert.deepEqual(expiredIds(rows, now), []);
});

test("mixed: 2 recent + 13 old keeps the 10 newest overall; the 5 oldest go", () => {
	const recent = [row("r1", 1), row("r2", 3)];
	const old = Array.from({ length: 13 }, (_, i) => row(`o${i}`, 20 + i));
	const rows = [...old, ...recent];
	// ranking: r1, r2, then o0..o7 fill the 10 newest; o8..o12 are past 10 and older than 14 days
	assert.deepEqual(sorted(expiredIds(rows, now)), [
		"o10",
		"o11",
		"o12",
		"o8",
		"o9",
	]);
});

test("a recent conversation outside the newest 10 is still kept (whichever keeps more)", () => {
	// 12 conversations used in the last 14 days: all kept even though only 10 are "newest"
	const rows = Array.from({ length: 12 }, (_, i) => row(`c${i}`, 1 + i));
	assert.deepEqual(expiredIds(rows, now), []);
});

test("exactly 14 days old and outside the newest 10 is kept; just past it expires", () => {
	const rows = [
		...Array.from({ length: 10 }, (_, i) => row(`n${i}`, 0.1 * (i + 1))),
		row("edge", 14),
		row("past", 14.01),
	];
	assert.deepEqual(expiredIds(rows, now), ["past"]);
});

test("an empty conversation older than an hour expires; a 10-minute-old one stays", () => {
	const empty = (id: string, ageMs: number): Kept => ({
		id,
		createdAt: new Date(now.getTime() - ageMs),
		lastAt: null,
	});
	const rows = [
		empty("old-empty", 61 * 60_000),
		empty("fresh-empty", 10 * 60_000),
		empty("edge-empty", 60 * 60_000),
	];
	assert.deepEqual(expiredIds(rows, now), ["old-empty"]);
});

test("empty conversations do not count toward the newest 10", () => {
	const used = Array.from({ length: 10 }, (_, i) => row(`u${i}`, 30 + i));
	const rows: Kept[] = [
		...used,
		{ id: "e", createdAt: new Date(now.getTime() - 5 * 60_000), lastAt: null },
	];
	assert.deepEqual(expiredIds(rows, now), []);
});

test("pruneConversations removes only the expired ids", async () => {
	const rows = Array.from({ length: 12 }, (_, i) => row(`c${i}`, 20 + i));
	const removed: [string, string[]][] = [];
	const out = await pruneConversations("u1", now, {
		rows: async (u) => {
			assert.equal(u, "u1");
			return rows;
		},
		remove: async (u, ids) => {
			removed.push([u, ids]);
		},
	});
	assert.deepEqual(sorted(out), ["c10", "c11"]);
	assert.equal(removed.length, 1);
	assert.equal(removed[0][0], "u1");
	assert.deepEqual(sorted(removed[0][1]), ["c10", "c11"]);
});

test("pruneConversations does not call remove when nothing expired", async () => {
	let calls = 0;
	const out = await pruneConversations("u1", now, {
		rows: async () => [row("a", 1), row("b", 2)],
		remove: async () => {
			calls++;
		},
	});
	assert.deepEqual(out, []);
	assert.equal(calls, 0);
});

test("sweepConversations sums per user and keeps going when one prune throws", async () => {
	const seen: string[] = [];
	const n = await sweepConversations(now, {
		users: async () => ["a", "b", "c"],
		prune: async (u, at) => {
			assert.equal(at, now);
			seen.push(u);
			if (u === "b") throw new Error("db down");
			return u === "a" ? ["x", "y"] : ["z"];
		},
	});
	assert.deepEqual(seen, ["a", "b", "c"]);
	assert.equal(n, 3);
});

test("sweepConversations with no users removes nothing", async () => {
	const n = await sweepConversations(now, {
		users: async () => [],
		prune: async () => {
			throw new Error("should not run");
		},
	});
	assert.equal(n, 0);
});
