import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { clearRoom } from "../src/lib/chat-clear";

let waits: number[] = [];
let warn: ReturnType<typeof mock.method>;
const sleep = async (ms: number) => {
	waits.push(ms);
};

beforeEach(() => {
	waits = [];
	warn = mock.method(console, "warn", () => {});
});

afterEach(() => {
	mock.restoreAll();
});

type Refusal = null | object;

function fakeRoom(
	count: number,
	refuse: (seq: number, attempt: number) => Refusal = () => null,
) {
	const present = new Set<number>();
	for (let seq = 1; seq <= count; seq++) present.add(seq);
	const redacted: number[] = [];
	const pages: (number | undefined)[] = [];
	const attempts = new Map<number, number>();
	const client = {
		getMessages: async (
			_room: string,
			{ beforeSeq, limit }: { beforeSeq?: number; limit?: number },
		) => {
			pages.push(beforeSeq);
			const size = Math.min(limit ?? 100, 100);
			const below = [...present]
				.filter((seq) => beforeSeq === undefined || seq < beforeSeq)
				.sort((a, b) => b - a);
			const page = below.slice(0, size).sort((a, b) => a - b);
			const lowest = page[0];
			const hasMore = [...present].some((seq) => seq < (lowest ?? Infinity));
			return {
				roomId: "r",
				messages: page.map((seq) => ({
					seq,
					time: "2026-12-05T10:00:00Z",
					senderId: "u",
					content: "x",
				})),
				hasMore,
			};
		},
		redactMessage: async (_room: string, seq: number) => {
			const attempt = (attempts.get(seq) ?? 0) + 1;
			attempts.set(seq, attempt);
			const refusal = refuse(seq, attempt);
			if (refusal !== null) throw refusal;
			present.delete(seq);
			redacted.push(seq);
			return { roomId: "r", seq, redacted: true };
		},
	};
	return { client, redacted, pages };
}

test("a room over two pages is emptied, each message redacted once", async () => {
	const f = fakeRoom(230);
	assert.deepEqual(await clearRoom(f.client as never, "r", "u", sleep), {
		cleared: 230,
		failed: 0,
	});
	assert.equal(new Set(f.redacted).size, 230);
	assert.equal(f.redacted.length, 230);
	assert.deepEqual(f.pages, [undefined, 131, 31]);
});

test("an empty room clears nothing and does not fail", async () => {
	const f = fakeRoom(0);
	assert.deepEqual(await clearRoom(f.client as never, "r", "u", sleep), {
		cleared: 0,
		failed: 0,
	});
});

test("a refused message is counted and the rest still go", async () => {
	const f = fakeRoom(10, (seq) =>
		seq === 4 || seq === 7 ? { kind: "Conflict", code: "legal_hold" } : null,
	);
	assert.deepEqual(await clearRoom(f.client as never, "r", "u", sleep), {
		cleared: 8,
		failed: 2,
	});
	assert.deepEqual(
		[...f.redacted].sort((a, b) => a - b),
		[1, 2, 3, 5, 6, 8, 9, 10],
	);
	assert.equal(warn.mock.callCount(), 2);
});

test("a rate limit is waited out and retried; a lasting one counts as failed", async () => {
	const f = fakeRoom(3, (seq, attempt) =>
		seq === 2 && attempt === 1
			? { kind: "RateLimited", retryAfterMs: 250 }
			: seq === 3
				? { kind: "RateLimited" }
				: null,
	);
	assert.deepEqual(await clearRoom(f.client as never, "r", "u", sleep), {
		cleared: 2,
		failed: 1,
	});
	assert.deepEqual(waits, [250, 1000, 1000]);
	assert.equal(warn.mock.callCount(), 1);
});

test("a failed read rejects", async () => {
	const client = {
		getMessages: async () => {
			throw new Error("down");
		},
		redactMessage: async () => {
			throw new Error("no");
		},
	};
	await assert.rejects(clearRoom(client as never, "r", "u", sleep));
});
