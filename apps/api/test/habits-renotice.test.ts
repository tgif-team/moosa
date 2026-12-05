import assert from "node:assert/strict";
import { test } from "node:test";
import { moosaMessageSchema } from "@moosa/shared";
import {
	type HabitRowLite,
	isDue,
	noticedLine,
	noticeOnOpen,
	RENOTICE_EVERY_MS,
	type RenoticeDeps,
	renotice,
	retireNoticed,
} from "../src/lib/habits/renotice";

const HABIT = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";
const ids = new Map<string, string>();
const row = (key: string, answer: string | null): HabitRowLite => {
	if (!ids.has(key))
		ids.set(
			key,
			`00000000-0000-4000-8000-${String(ids.size + 100).padStart(12, "0")}`,
		);
	return {
		id: ids.get(key) ?? "",
		factKey: key,
		text: `Text ${key}.`,
		evidence: `evidence ${key}`,
		answer,
		createdAt: new Date("2026-12-01T10:00:00Z"),
	};
};

function deps(over: Partial<RenoticeDeps> = {}) {
	const built: [string, boolean][] = [];
	const sent: string[] = [];
	const full: RenoticeDeps = {
		rows: async () => [],
		purchasesSince: async () => 0,
		build: async (u, refresh) => {
			built.push([u, refresh]);
		},
		deliver: async (_u, content) => {
			sent.push(content);
		},
		now: () => new Date("2026-12-05T10:00:00Z"),
		...over,
	};
	const wrapped: RenoticeDeps = {
		...full,
		build: async (u, refresh) => {
			built.push([u, refresh]);
			return over.build?.(u, refresh);
		},
	};
	return { deps: wrapped, built, sent };
}

test("a re-check is due only with no open question and enough new purchases", () => {
	assert.equal(isDue([], 0), true);
	assert.equal(isDue([row("a", "yes")], 9), false);
	assert.equal(isDue([row("a", "yes")], 10), true);
	assert.equal(isDue([row("a", "yes"), row("b", null)], 50), false);
});

test("a new fact is asked about once, with its evidence", async () => {
	let rows = [row("a", "yes")];
	const d = deps({
		rows: async () => rows,
		purchasesSince: async () => 12,
		build: async () => {
			rows = [...rows, row("b", null)];
		},
	});
	assert.equal(await renotice("u1", d.deps), "asked");
	const line = moosaMessageSchema.parse(JSON.parse(d.sent[0] ?? ""));
	assert.equal(line.kind, "noticed");
	assert.equal(line.body, "I noticed something: Text b. Is that you?");
	assert.equal(line.evidence, "evidence b");
	assert.equal(await renotice("u1", d.deps), "not_due");
	assert.equal(d.sent.length, 1);
});

test("nothing new, not due and a failing build send nothing", async () => {
	const same = deps({
		rows: async () => [row("a", "yes")],
		purchasesSince: async () => 12,
	});
	assert.equal(await renotice("u1", same.deps), "nothing_new");
	const quiet = deps({
		rows: async () => [row("a", "yes")],
		purchasesSince: async () => 2,
	});
	assert.equal(await renotice("u1", quiet.deps), "not_due");
	assert.equal(quiet.built.length, 0);
	const warn = console.warn;
	console.warn = () => {};
	try {
		const boom = deps({
			rows: async () => [],
			build: async () => {
				throw new Error("ai");
			},
		});
		assert.equal(await renotice("u1", boom.deps), "nothing_new");
		assert.equal(boom.sent.length, 0);
	} finally {
		console.warn = warn;
	}
});

test("the first build for a user without habits is not a refresh", async () => {
	const d = deps({ rows: async () => [] });
	await renotice("u1", d.deps);
	assert.deepEqual(d.built, [["u1", false]]);
});

test("once a day per user", () => {
	const ran: string[] = [];
	const run = (u: string) => ran.push(u);
	assert.equal(noticeOnOpen("u9", 1_000, run), true);
	assert.equal(noticeOnOpen("u9", 1_000 + RENOTICE_EVERY_MS - 1, run), false);
	assert.equal(noticeOnOpen("u9", 1_000 + RENOTICE_EVERY_MS, run), true);
	assert.deepEqual(ran, ["u9", "u9"]);
});

test("answering retires the line that asked", async () => {
	const redacted: number[] = [];
	const line = (id: string) =>
		JSON.stringify(noticedLine({ id, text: "T.", evidence: "e" }, new Date()));
	const messages = async () => [
		{ seq: 4, senderId: "moosa", content: line(HABIT) },
		{ seq: 5, senderId: "moosa", content: line(OTHER) },
		{ seq: 6, senderId: "u1", content: line(HABIT) },
	];
	assert.equal(
		await retireNoticed("u1", HABIT, {
			messages,
			redact: async (_u, seq) => {
				redacted.push(seq);
			},
		}),
		1,
	);
	assert.deepEqual(redacted, [4]);
});
