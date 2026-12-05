import assert from "node:assert/strict";
import { test } from "node:test";
import { awaitingAnswer, threadItems } from "../lib/inbox.ts";

const answer = (seq: number, body = "Hi") => ({
	seq,
	senderId: "moosa",
	content: JSON.stringify({ type: "answer", body }),
});

test("threadItems turns an answer into a moosa item", () => {
	assert.deepEqual(threadItems([answer(4)], "u1"), [
		{ key: "4", seq: 4, from: "moosa", body: "Hi" },
	]);
});

test("threadItems shows the body of a moosa message", () => {
	const content = JSON.stringify({
		v: 1,
		id: "00000000-0000-4000-8000-000000000001",
		kind: "nudge",
		body: "Long day?",
		goalWords: null,
		evidence: null,
		createdAt: "2026-12-05T10:00:00.000Z",
	});
	const items = threadItems([{ seq: 1, senderId: "moosa", content }], "u1");
	assert.equal(items[0]?.body, "Long day?");
});

test("threadItems skips what is not a thread line", () => {
	const items = threadItems(
		[
			{ seq: 1, senderId: "moosa", content: "not json" },
			{ seq: 2, senderId: "moosa", content: '{"type":"other"}' },
			{ seq: 3, senderId: "system", content: '{"type":"refresh"}' },
			{ seq: 4, senderId: "u2", content: "hey" },
		],
		"u1",
	);
	assert.deepEqual(items, []);
});

test("threadItems keeps the user's own message", () => {
	const m = [{ seq: 3, senderId: "u1", content: "Why?" }];
	assert.deepEqual(threadItems(m, "u1"), [
		{ key: "3", seq: 3, from: "me", body: "Why?" },
	]);
	assert.deepEqual(threadItems(m, undefined), []);
});

test("threadItems sorts by seq and drops duplicates", () => {
	const items = threadItems([answer(5), answer(3), answer(3)], "u1");
	assert.deepEqual(
		items.map((i) => i.seq),
		[3, 5],
	);
});

test("awaitingAnswer waits for a moosa item after the ack", () => {
	const mine = { key: "4", seq: 4, from: "me", body: "x" } as const;
	const moosa = (seq: number) =>
		({ key: String(seq), seq, from: "moosa", body: "x" }) as const;
	assert.equal(awaitingAnswer([], null), false);
	assert.equal(awaitingAnswer([moosa(2)], 3), true);
	assert.equal(awaitingAnswer([moosa(4)], 3), false);
	assert.equal(awaitingAnswer([mine], 3), true);
});
