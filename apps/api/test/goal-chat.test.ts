import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { type CreateGoal, parseGoalChat } from "@moosa/shared";
import {
	GOAL_BUSY,
	GOAL_HISTORY_GAP_MS,
	GOAL_LIMIT,
	GOAL_THREAD,
	GOAL_TOO_LONG,
	type GoalChatDeps,
	goalTurn,
	replyInGoalChat,
} from "../src/lib/goal-chat";
import { FOLLOW_UP } from "../src/lib/goal-draft";

const at = new Date("2026-12-05T10:10:00.000Z");
const ago = (ms: number) => new Date(at.getTime() - ms).toISOString();
const mine = (seq: number, msAgo: number, content: string) => ({
	seq,
	senderId: "u1",
	time: ago(msAgo),
	content,
});
const moosa = (seq: number, msAgo: number, json: unknown) => ({
	seq,
	senderId: "moosa",
	time: ago(msAgo),
	content: JSON.stringify(json),
});
const limit: CreateGoal = {
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const marker = JSON.stringify({
	type: "goal_used",
	seq: 3,
	card: 0,
	title: "x",
});

function fakes(over: Partial<GoalChatDeps> = {}) {
	const sent: string[] = [];
	const drafted: unknown[][] = [];
	const deps: GoalChatDeps = {
		thread: async () => [],
		draft: async (...args) => {
			drafted.push(args);
			return { goals: [limit] };
		},
		deliver: async (_userId, content) => {
			sent.push(content);
		},
		...over,
	};
	return { sent, drafted, deps };
}

beforeEach(() => {
	mock.method(console, "info", () => {});
	mock.method(console, "warn", () => {});
});

afterEach(() => {
	mock.restoreAll();
});

test("drafted goals go back as one drafts message", async () => {
	const { sent, drafted, deps } = fakes();
	const reply = await replyInGoalChat("u1", " less delivery ", deps, at, 5);
	assert.deepEqual(reply, { type: "goal_drafts", goals: [limit] });
	assert.equal(sent.length, 1);
	assert.deepEqual(parseGoalChat(sent[0]), reply);
	assert.deepEqual(drafted[0], ["less delivery", "2026-12-05", []]);
});

test("a vague message gets the follow-up question", async () => {
	const { sent, deps } = fakes({
		draft: async () => ({ followUp: "How much a week?" }),
	});
	const reply = await replyInGoalChat("u1", "hmm", deps, at, 5);
	assert.deepEqual(reply, {
		type: "goal_follow_up",
		body: "How much a week?",
	});
	assert.equal(sent.length, 1);
});

test("a long model follow-up is cut to what the phone accepts", async () => {
	const { sent, deps } = fakes({
		draft: async () => ({ followUp: "x".repeat(700) }),
	});
	await replyInGoalChat("u1", "hmm", deps, at, 5);
	const parsed = parseGoalChat(sent[0]);
	assert.equal(parsed?.type, "goal_follow_up");
	assert.equal(parsed?.type === "goal_follow_up" && parsed.body.length, 600);
});

test("a marker and an empty message get no reply", async () => {
	const fetched: string[] = [];
	const { sent, drafted, deps } = fakes({
		thread: async (userId) => {
			fetched.push(userId);
			return [];
		},
	});
	assert.equal(await replyInGoalChat("u1", marker, deps, at, 5), null);
	assert.equal(await replyInGoalChat("u1", "   ", deps, at, 6), null);
	assert.deepEqual([sent, drafted, fetched], [[], [], []]);
});

test("JSON that is not a marker is drafted as text", async () => {
	const { sent, drafted, deps } = fakes();
	const content = '{"type":"goal_drafts","goals":[]}';
	await replyInGoalChat("u1", content, deps, at, 5);
	assert.equal(drafted[0][0], content);
	assert.equal(sent.length, 1);
});

test("the rate limit counts messages, not markers", async () => {
	const texts = Array.from({ length: GOAL_LIMIT + 1 }, (_, i) =>
		mine(i + 1, 1000, `m${i}`),
	);
	const a = fakes({ thread: async () => texts });
	assert.deepEqual(await replyInGoalChat("u1", "more", a.deps, at, 99), {
		type: "goal_follow_up",
		body: GOAL_BUSY,
	});
	assert.equal(a.drafted.length, 0);
	const mixed = [
		...texts.slice(0, GOAL_LIMIT),
		...Array.from({ length: 5 }, (_, i) => mine(50 + i, 1000, marker)),
	];
	const b = fakes({ thread: async () => mixed });
	const reply = await replyInGoalChat("u1", "more", b.deps, at, 99);
	assert.equal(reply?.type, "goal_drafts");
});

test("a back-and-forth with markers reaches the rate limit in what the chat reads", async () => {
	const talk = Array.from({ length: GOAL_LIMIT + 1 }, (_, i) => [
		mine(3 * i + 1, 1000, `m${i}`),
		moosa(3 * i + 2, 1000, { type: "goal_follow_up", body: "ok" }),
		...(i < 5 ? [mine(3 * i + 3, 1000, marker)] : []),
	])
		.flat()
		.slice(-GOAL_THREAD);
	assert.ok(GOAL_THREAD >= 2 * GOAL_LIMIT + 1);
	const { drafted, deps } = fakes({ thread: async () => talk });
	assert.deepEqual(await replyInGoalChat("u1", "more", deps, at, 999), {
		type: "goal_follow_up",
		body: GOAL_BUSY,
	});
	assert.equal(drafted.length, 0);
});

test("the draft still sees a card after ten quiet minutes, not past the gap", async () => {
	const room = (cardAgo: number) => [
		mine(1, cardAgo + 5000, "less delivery"),
		moosa(2, cardAgo, { type: "goal_drafts", goals: [limit] }),
		mine(3, 0, "make it 8000"),
	];
	const close = fakes({ thread: async () => room(10 * 60_000) });
	await replyInGoalChat("u1", "make it 8000", close.deps, at, 3);
	assert.equal((close.drafted[0]?.[2] as unknown[] | undefined)?.length, 2);
	const far = fakes({ thread: async () => room(GOAL_HISTORY_GAP_MS + 1) });
	await replyInGoalChat("u1", "make it 8000", far.deps, at, 3);
	assert.deepEqual(far.drafted[0]?.[2], []);
});

test("301 characters are refused, 300 are drafted", async () => {
	const { drafted, deps } = fakes();
	assert.deepEqual(await replyInGoalChat("u1", "a".repeat(301), deps, at, 5), {
		type: "goal_follow_up",
		body: GOAL_TOO_LONG,
	});
	assert.equal(drafted.length, 0);
	const reply = await replyInGoalChat("u1", "a".repeat(300), deps, at, 6);
	assert.equal(reply?.type, "goal_drafts");
});

test("the draft sees the recent turns, without markers or old messages", async () => {
	const { drafted, deps } = fakes({
		thread: async () => [
			mine(1, 3_600_000, "old one"),
			mine(2, 120_000, "less delivery"),
			moosa(3, 115_000, { type: "goal_drafts", goals: [limit] }),
			mine(4, 60_000, marker),
			mine(5, 0, "make it 8000"),
		],
	});
	await replyInGoalChat("u1", "make it 8000", deps, at, 5);
	assert.deepEqual(drafted[0][2], [
		{ from: "user", text: "less delivery" },
		{
			from: "moosa",
			text: JSON.stringify([
				{
					type: "limit",
					subject: "delivery",
					cap: { amount: "10000", currency: "HUF" },
					period: "week",
				},
			]),
		},
	]);
});

test("goalTurn reads each kind of room message", () => {
	assert.deepEqual(
		goalTurn(moosa(1, 0, { type: "goal_follow_up", body: "Q?" }), "u1"),
		{ from: "moosa", text: "Q?" },
	);
	assert.equal(
		goalTurn(moosa(1, 0, { type: "answer", body: "Hi" }), "u1"),
		null,
	);
	assert.equal(
		goalTurn({ ...mine(1, 0, "hi"), senderId: "someone-else" }, "u1"),
		null,
	);
	assert.equal(goalTurn(mine(1, 0, marker), "u1"), null);
});

test("a failed draft still answers", async () => {
	const { sent, deps } = fakes({
		draft: async () => {
			throw new Error("boom");
		},
	});
	const reply = await replyInGoalChat("u1", "less delivery", deps, at, 5);
	assert.deepEqual(reply, { type: "goal_follow_up", body: FOLLOW_UP });
	assert.equal(sent.length, 1);
});

test("an unreadable room is answered without history", async () => {
	const { drafted, deps } = fakes({ thread: async () => [] });
	const reply = await replyInGoalChat("u1", "less delivery", deps, at, 5);
	assert.equal(reply?.type, "goal_drafts");
	assert.deepEqual(drafted[0][2], []);
});

test("a failed delivery stays calm", async () => {
	const { deps } = fakes({
		deliver: async () => {
			throw new Error("down");
		},
	});
	const reply = await replyInGoalChat("u1", "less delivery", deps, at, 5);
	assert.equal(reply?.type, "goal_drafts");
});
