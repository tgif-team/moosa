import assert from "node:assert/strict";
import { test } from "node:test";
import { awaitingAnswer, latestRefreshSeq, threadItems } from "../lib/inbox.ts";

const answer = (seq: number, body = "Hi") => ({
	seq,
	senderId: "moosa",
	content: JSON.stringify({ type: "answer", body }),
});

test("threadItems turns an answer into a moosa item", () => {
	assert.deepEqual(threadItems([answer(4)], "u1"), [
		{ key: "4", seq: 4, from: "moosa", kind: "answer", body: "Hi" },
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
	assert.equal(items[0]?.kind, "message");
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
		{ key: "3", seq: 3, from: "me", kind: "message", body: "Why?" },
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

test("awaitingAnswer waits for a moosa answer after the ack", () => {
	const mine = {
		key: "4",
		seq: 4,
		from: "me",
		kind: "message",
		body: "x",
	} as const;
	const moosa = (seq: number, kind: "answer" | "message" = "answer") =>
		({ key: String(seq), seq, from: "moosa", kind, body: "x" }) as const;
	assert.equal(awaitingAnswer([], null), false);
	assert.equal(awaitingAnswer([moosa(2)], 3), true);
	assert.equal(awaitingAnswer([moosa(4)], 3), false);
	assert.equal(awaitingAnswer([mine], 3), true);
	assert.equal(awaitingAnswer([moosa(4, "message")], 3), true);
});

const refresh = (
	seq: number,
	senderId = "system",
	content = '{"type":"refresh"}',
) => ({
	seq,
	senderId,
	content,
});

test("latestRefreshSeq picks the highest system refresh", () => {
	assert.equal(latestRefreshSeq([refresh(2), refresh(7), refresh(5)]), 7);
});

test("latestRefreshSeq ignores refreshes not sent by the system", () => {
	assert.equal(latestRefreshSeq([refresh(3, "u1"), refresh(4, "moosa")]), null);
});

test("latestRefreshSeq ignores system notices and invalid json", () => {
	assert.equal(
		latestRefreshSeq([
			refresh(1, "system", '{"roomId":"x","senderId":"y","seq":1}'),
			refresh(2, "system", "nope"),
		]),
		null,
	);
});

test("latestRefreshSeq is null for no messages", () => {
	assert.equal(latestRefreshSeq([]), null);
});
