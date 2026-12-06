import assert from "node:assert/strict";
import { test } from "node:test";
import type { DailyReview } from "@moosa/shared";
import { moosaAnswerSchema } from "@moosa/shared";
import {
	moosaText,
	previewOf,
	questionsIn,
	type RoomReader,
	roomAskDeps,
	roomConfirmDeps,
} from "../../src/lib/conversations/room";
import {
	type AskDeps,
	askMoosa,
	buildPack,
	NO_ACTION,
	NO_LOOKUP,
	NO_REFS,
	type ThreadMessage,
} from "../../src/lib/moosa/ask";
import type { NowContext } from "../../src/lib/moosa/now";

const at = new Date("2026-12-05T17:00:00.000Z");
const ago = (ms: number) => new Date(at.getTime() - ms).toISOString();
const q = (seq: number, ms: number, text: string): ThreadMessage => ({
	seq,
	senderId: "u1",
	time: ago(ms),
	content: text,
});
const a = (seq: number, ms: number, body: string): ThreadMessage => ({
	seq,
	senderId: "moosa",
	time: ago(ms),
	content: JSON.stringify({ type: "answer", body }),
});

const rooms: Record<string, ThreadMessage[]> = {
	A: [
		q(1, 100_000, "How much coffee did I buy?"),
		a(2, 90_000, "Coffee came to 5 000 Ft."),
	],
	B: [
		q(1, 100_000, "How often did I go to Lidl?"),
		a(2, 90_000, "Lidl showed up 4 times."),
	],
};

function fakeClient() {
	const reads: { roomId: string; o: Record<string, unknown> }[] = [];
	const sends: { roomId: string; userId: string; content: string }[] = [];
	const client: RoomReader = {
		getMessages: async (roomId, o) => {
			reads.push({ roomId, o });
			const all = rooms[roomId] ?? [];
			let m = all;
			if (o.afterSeq !== undefined)
				m = m.filter((x) => x.seq > (o.afterSeq as number));
			if (o.beforeSeq !== undefined)
				m = m.filter((x) => x.seq < (o.beforeSeq as number));
			return { messages: m };
		},
		sendAsUser: async (roomId, userId, content) => {
			sends.push({ roomId, userId, content });
			return { seq: 99 };
		},
	};
	return { client, reads, sends };
}

const now = {
	at: "2026-12-05T17:00:00.000Z",
	context: {
		weekday: "Saturday",
		timeOfDay: "evening",
		hoursBooked: 6,
		lastEventEnd: null,
		workoutToday: true,
		hoursSinceLastFoodPurchase: 5,
		deadlineWithin48h: false,
	},
	goals: [],
	spentToday: { amount: "2300.00", currency: "HUF" },
	nudgesToday: 0,
	similar: {
		matched: 3,
		of: 4,
		outcome: "delivery",
		label: "3 of your last 4 long Saturdays",
		longDay: true,
	},
} as unknown as NowContext;
const review = {
	date: "2026-12-04",
	score: 41,
	tier: { label: "Off track" },
	stage: "calibrated",
	insight: "x",
	contributors: [],
	goalCheckIns: [],
	todaysRoom: null,
} as unknown as DailyReview;
const pack = buildPack(now, review, [] as never, []);

const askFakes = () => {
	const asked: Record<string, unknown>[] = [];
	const deps: Partial<AskDeps> = {
		aiOn: async () => true,
		decide: (async () => ({
			topic: {
				type: "choice",
				choice: "own",
				confidence: 0.9,
				probabilities: {},
			},
		})) as unknown as AskDeps["decide"],
		loadPack: async () => ({ pack, refs: NO_REFS }),
		ask: async (input) => {
			asked.push(input);
			return {
				kind: "answer",
				body: "Last week you spent less.",
				lookup: NO_LOOKUP,
				action: NO_ACTION,
			};
		},
		reportData: async () => ({
			rows: [],
			firstDay: null,
			days: new Map(),
			specialDays: [],
		}),
	};
	return { asked, deps };
};

test("a question in room A sees only room A's history and is answered in room A", async () => {
	const { client, reads, sends } = fakeClient();
	const { asked, deps } = askFakes();
	// the new question lands in room A as seq 3
	rooms.A.push(q(3, 0, "and last week?"));
	try {
		await askMoosa(
			"u1",
			"and last week?",
			{ ...deps, ...roomAskDeps("A", async () => client) },
			at,
			3,
		);
	} finally {
		rooms.A.pop();
	}
	assert.equal(asked.length, 1);
	const seen = JSON.stringify(asked[0]);
	assert.match(seen, /coffee/i);
	assert.doesNotMatch(seen, /lidl/i);
	assert.deepEqual(asked[0].history, [
		{ from: "user", text: "How much coffee did I buy?" },
		{ from: "moosa", text: "Coffee came to 5 000 Ft." },
	]);
	assert.ok(reads.length > 0);
	assert.ok(reads.every((r) => r.roomId === "A"));
	assert.equal(sends.length, 1);
	assert.equal(sends[0].roomId, "A");
	assert.equal(sends[0].userId, "moosa");
	assert.equal(
		moosaAnswerSchema.parse(JSON.parse(sends[0].content)).body,
		"Last week you spent less.",
	);
});

test("the same question in room B sees room B only", async () => {
	const { client, reads, sends } = fakeClient();
	const { asked, deps } = askFakes();
	rooms.B.push(q(3, 0, "and last week?"));
	try {
		await askMoosa(
			"u1",
			"and last week?",
			{ ...deps, ...roomAskDeps("B", async () => client) },
			at,
			3,
		);
	} finally {
		rooms.B.pop();
	}
	const seen = JSON.stringify(asked[0]);
	assert.match(seen, /lidl/i);
	assert.doesNotMatch(seen, /coffee/i);
	assert.ok(reads.every((r) => r.roomId === "B"));
	assert.deepEqual(
		sends.map((s) => s.roomId),
		["B"],
	);
});

test("a thread that cannot be read gives an empty history, not an error", async () => {
	const deps = roomAskDeps("A", async () => {
		throw new Error("dotwire down");
	});
	assert.deepEqual(await deps.thread("u1"), []);
});

test("roomConfirmDeps messageAt and messagesAfter read only their own room", async () => {
	const { client, reads, sends } = fakeClient();
	const deps = roomConfirmDeps("A", async () => client);
	const one = await deps.messageAt("u1", 2);
	assert.equal(one?.seq, 2);
	assert.match(one?.content ?? "", /Coffee/);
	assert.equal(await deps.messageAt("u1", 7), null);
	const after = await deps.messagesAfter("u1", 1);
	assert.deepEqual(
		after.map((m) => m.seq),
		[2],
	);
	assert.ok(reads.length >= 3);
	assert.ok(reads.every((r) => r.roomId === "A"));
	await deps.deliver("u1", "hello");
	assert.deepEqual(sends, [{ roomId: "A", userId: "moosa", content: "hello" }]);
});

test("messagesAfter pages through a long room", async () => {
	const long: ThreadMessage[] = Array.from({ length: 230 }, (_, i) => ({
		seq: i + 1,
		senderId: "u1",
		time: ago(0),
		content: "x",
	}));
	const pages: (number | undefined)[] = [];
	const client: RoomReader = {
		getMessages: async (_r, o) => {
			pages.push(o.afterSeq);
			return {
				messages: long
					.filter((m) => m.seq > (o.afterSeq ?? 0))
					.slice(0, o.limit),
			};
		},
		sendAsUser: async () => ({ seq: 1 }),
	};
	const all = await roomConfirmDeps("A", async () => client).messagesAfter(
		"u1",
		0,
	);
	assert.equal(all.length, 230);
	assert.deepEqual(pages, [0, 100, 200]);
});

test("moosaText, previewOf and questionsIn", () => {
	assert.equal(
		moosaText(JSON.stringify({ type: "answer", body: "Hi there" })),
		"Hi there",
	);
	assert.equal(moosaText("plain text"), null);
	assert.equal(moosaText(JSON.stringify({ foo: 1 })), null);
	assert.equal(previewOf("  a \n  b  "), "a b");
	const long = previewOf("word ".repeat(100));
	assert.ok(long.length <= 140);
	assert.ok(long.endsWith("…"));
	const msgs = [
		q(5, 0, "second"),
		q(1, 0, "first"),
		a(2, 0, "answer"),
		q(3, 0, "   "),
		{
			seq: 4,
			senderId: "u1",
			time: ago(0),
			content: JSON.stringify({ type: "confirm", seq: 2 }),
		},
		{ seq: 6, senderId: "other", time: ago(0), content: "not mine" },
	];
	assert.deepEqual(questionsIn(msgs, "u1"), [
		{ seq: 1, text: "first" },
		{ seq: 5, text: "second" },
	]);
});
