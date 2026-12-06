import assert from "node:assert/strict";
import { test } from "node:test";
import { askEnvelope, confirmMessage } from "@moosa/shared";
import {
	type ConversationDeps,
	conversationPostSend,
	retitle,
	settled,
} from "../../src/lib/conversations/post-send";
import type { RoomReader } from "../../src/lib/conversations/room";
import type { ConversationRow } from "../../src/lib/conversations/store";
import type { ThreadMessage } from "../../src/lib/moosa/ask";

const NOW = new Date("2026-12-06T10:00:00.000Z");
const conv = (over: Partial<ConversationRow> = {}): ConversationRow =>
	({
		id: "room1",
		userId: "u1",
		title: null,
		retitled: 0,
		preview: null,
		screen: null,
		label: null,
		questions: 0,
		createdAt: NOW,
		lastAt: null,
		...over,
	}) as ConversationRow;

const msg = (
	seq: number,
	senderId: string,
	content: string,
): ThreadMessage => ({
	seq,
	senderId,
	time: NOW.toISOString(),
	content,
});
const answer = (body: string) => JSON.stringify({ type: "answer", body });

function harness(c: ConversationRow | null, thread: ThreadMessage[] = []) {
	const log = {
		asked: [] as {
			userId: string;
			content: string;
			seq: number;
			deps: unknown;
		}[],
		confirmed: [] as { seq: number; goal?: unknown }[],
		noteQuestion: [] as unknown[][],
		noteAnswer: [] as unknown[][],
		setTitle: [] as unknown[][],
		model: [] as { task: string; input: Record<string, unknown> }[],
		rooms: [] as string[],
	};
	let modelOut: unknown = null;
	let aiOn = true;
	const room: RoomReader = {
		getMessages: async (roomId) => {
			log.rooms.push(roomId);
			return { messages: thread };
		},
		sendAsUser: async () => ({ seq: 1 }),
	};
	const deps: Partial<ConversationDeps> = {
		find: async () => c,
		ask: async (userId, content, d, seq) => {
			log.asked.push({ userId, content, seq, deps: d });
		},
		confirm: async (_u, seq, _d, goal) => {
			log.confirmed.push({ seq, goal });
		},
		noteQuestion: async (...a) => {
			log.noteQuestion.push(a);
		},
		noteAnswer: async (...a) => {
			log.noteAnswer.push(a);
		},
		setTitle: async (...a) => {
			log.setTitle.push(a);
		},
		aiOn: async () => aiOn,
		model: (async (task: string, input: Record<string, unknown>) => {
			log.model.push({ task, input });
			return modelOut;
		}) as ConversationDeps["model"],
		room: async () => room,
		now: () => NOW,
	};
	return {
		log,
		deps,
		setModel: (v: unknown) => {
			modelOut = v;
		},
		setAi: (v: boolean) => {
			aiOn = v;
		},
	};
}

const ctx = (content: string, senderUserId = "u1", seq = 3) => ({
	roomId: "room1",
	seq,
	content,
	senderUserId,
});

test("returns false when the room is not a conversation", async () => {
	const h = harness(null);
	assert.equal(await conversationPostSend(ctx("hi"), h.deps), false);
	await settled();
	assert.equal(h.log.asked.length, 0);
	assert.equal(h.log.noteQuestion.length, 0);
});

test("a user question is noted with questions+1 and the viewing, then asked in the room", async () => {
	const h = harness(conv({ questions: 2 }));
	const content = askEnvelope("was this planned?", {
		screen: "purchase",
		label: "Lidl · 3 450 Ft",
	});
	assert.equal(await conversationPostSend(ctx(content), h.deps), true);
	await settled();
	assert.equal(h.log.noteQuestion.length, 1);
	const [id, at, viewing, questions] = h.log.noteQuestion[0];
	assert.equal(id, "room1");
	assert.equal(at, NOW);
	assert.deepEqual(viewing, { screen: "purchase", label: "Lidl · 3 450 Ft" });
	assert.equal(questions, 3);
	assert.equal(h.log.asked.length, 1);
	assert.equal(h.log.asked[0].userId, "u1");
	assert.equal(h.log.asked[0].content, content);
	assert.equal(h.log.asked[0].seq, 3);
	// the deps given to ask read the conversation's own room
	const d = h.log.asked[0].deps as { thread: (u: string) => Promise<unknown> };
	await d.thread("u1");
	assert.deepEqual(h.log.rooms, ["room1"]);
	assert.equal(h.log.confirmed.length, 0);
});

test("a plain-text question has no viewing", async () => {
	const h = harness(conv());
	await conversationPostSend(ctx("how much?"), h.deps);
	await settled();
	assert.equal(h.log.noteQuestion[0][2], null);
	assert.equal(h.log.noteQuestion[0][3], 1);
});

test("a confirm message goes to confirm, not ask, and is not counted as a question", async () => {
	const h = harness(conv());
	assert.equal(
		await conversationPostSend(ctx(confirmMessage(7)), h.deps),
		true,
	);
	await settled();
	assert.deepEqual(h.log.confirmed, [{ seq: 7, goal: undefined }]);
	assert.equal(h.log.asked.length, 0);
	assert.equal(h.log.noteQuestion.length, 0);
});

test("a Moosa answer updates the preview and titles the conversation", async () => {
	const thread = [msg(1, "u1", "How much coffee?")];
	const h = harness(conv(), thread);
	h.setModel({ title: "Coffee spending" });
	assert.equal(
		await conversationPostSend(
			ctx(answer("Coffee came to 5 000 Ft."), "moosa", 2),
			h.deps,
		),
		true,
	);
	await settled();
	assert.deepEqual(h.log.noteAnswer, [
		["room1", NOW, "Coffee came to 5 000 Ft."],
	]);
	assert.deepEqual(h.log.setTitle, [["room1", "Coffee spending", false]]);
});

test("a Moosa message that is not an answer gets no preview and no title", async () => {
	const h = harness(conv(), [msg(1, "u1", "hi")]);
	await conversationPostSend(ctx('{"v":1,"kind":"nudge"}', "moosa", 2), h.deps);
	await settled();
	assert.deepEqual(h.log.noteAnswer, [["room1", NOW, null]]);
	assert.equal(h.log.setTitle.length, 0);
	assert.equal(h.log.model.length, 0);
});

test("another sender is handled and nothing is called", async () => {
	const h = harness(conv());
	assert.equal(
		await conversationPostSend(ctx("hello", "stranger"), h.deps),
		true,
	);
	await settled();
	assert.equal(h.log.asked.length, 0);
	assert.equal(h.log.confirmed.length, 0);
	assert.equal(h.log.noteQuestion.length, 0);
	assert.equal(h.log.noteAnswer.length, 0);
	assert.equal(h.log.setTitle.length, 0);
});

test("a failing ask does not make the webhook fail", async () => {
	const h = harness(conv());
	h.deps.ask = async () => {
		throw new Error("boom");
	};
	assert.equal(await conversationPostSend(ctx("how much?"), h.deps), true);
	await settled();
});

// retitle

const thread3 = [
	msg(1, "u1", "How much coffee?"),
	msg(2, "moosa", answer("5 000 Ft")),
	msg(3, "u1", "And tea?"),
	msg(4, "moosa", answer("2 000 Ft")),
	msg(5, "u1", "What about Lidl?"),
];

test("retitle: no title, AI on: the cleaned model title is saved", async () => {
	const h = harness(conv());
	h.setModel({ title: '  "November spending." ' });
	await retitle(
		conv(),
		"answer",
		6,
		[msg(1, "u1", "How much did I spend?")],
		h.deps as never,
	);
	assert.deepEqual(h.log.setTitle, [["room1", "November spending", false]]);
	assert.equal(h.log.model.length, 1);
	assert.equal(h.log.model[0].input.question, "How much did I spend?");
	assert.equal(h.log.model[0].input.language, "en");
});

test("retitle: AI off uses the first question and never calls the model", async () => {
	const h = harness(conv());
	h.setAi(false);
	h.setModel({ title: "Should not be used" });
	await retitle(
		conv(),
		"answer",
		2,
		[msg(1, "u1", "How much did I spend?")],
		h.deps as never,
	);
	assert.equal(h.log.model.length, 0);
	assert.deepEqual(h.log.setTitle, [["room1", "How much did I spend", false]]);
});

test("retitle: model returns null falls back to the first question", async () => {
	const h = harness(conv());
	h.setModel(null);
	await retitle(
		conv(),
		"answer",
		2,
		[msg(1, "u1", "Why was Thursday costly?")],
		h.deps as never,
	);
	assert.deepEqual(h.log.setTitle, [
		["room1", "Why was Thursday costly", false],
	]);
});

test("retitle: an unusable model title falls back too", async () => {
	const h = harness(conv());
	h.setModel({ title: "this title has far too many words in it" });
	await retitle(
		conv(),
		"answer",
		2,
		[msg(1, "u1", "Coffee spend?")],
		h.deps as never,
	);
	assert.deepEqual(h.log.setTitle, [["room1", "Coffee spend", false]]);
});

test("retitle: a shift on the 3rd question sets the new title as retitled", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setModel({ shifted: true, title: "Lidl visits" });
	await retitle(c, "answer", 6, thread3, h.deps as never);
	assert.deepEqual(h.log.setTitle, [["room1", "Lidl visits", true]]);
	assert.equal(h.log.model[0].input.question, "What about Lidl?");
	assert.equal(h.log.model[0].input.title, "Coffee spending");
});

test("retitle: no shift leaves the title alone", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setModel({ shifted: false, title: "Coffee spending" });
	await retitle(c, "answer", 6, thread3, h.deps as never);
	assert.equal(h.log.model.length, 1);
	assert.equal(h.log.setTitle.length, 0);
});

test("retitle: already retitled once never asks the model again", async () => {
	const c = conv({ title: "Coffee spending", retitled: 1 });
	const h = harness(c);
	h.setModel({ shifted: true, title: "Lidl visits" });
	await retitle(c, "answer", 6, thread3, h.deps as never);
	assert.equal(h.log.model.length, 0);
	assert.equal(h.log.setTitle.length, 0);
});

test("retitle: fewer than 3 questions never asks the model", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setModel({ shifted: true, title: "Lidl visits" });
	await retitle(c, "answer", 4, thread3.slice(0, 3), h.deps as never);
	assert.equal(h.log.model.length, 0);
	assert.equal(h.log.setTitle.length, 0);
});

test("retitle: a titled conversation with AI off does not call the model", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setAi(false);
	await retitle(c, "answer", 6, thread3, h.deps as never);
	assert.equal(h.log.model.length, 0);
});

test("retitle: only questions before the answer's seq count", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setModel({ shifted: true, title: "Lidl visits" });
	// answer to question seq 3: only 2 questions came before it
	await retitle(c, "answer", 4, thread3, h.deps as never);
	assert.equal(h.log.model.length, 0);
});

test("retitle: a shifted title equal to the current one is not saved", async () => {
	const c = conv({ title: "Coffee spending" });
	const h = harness(c);
	h.setModel({ shifted: true, title: "Coffee spending" });
	await retitle(c, "answer", 6, thread3, h.deps as never);
	assert.equal(h.log.setTitle.length, 0);
});

test("an undo tap in a conversation goes to undo in that room, not to ask", async () => {
	const h = harness(conv());
	const undone: { target: number; seq: number }[] = [];
	const deps = {
		...h.deps,
		undo: async (_u: string, target: number, seq: number) => {
			undone.push({ target, seq });
		},
	};
	assert.equal(
		await conversationPostSend(
			ctx(JSON.stringify({ type: "undo", seq: 5 }), "u1", 9),
			deps,
		),
		true,
	);
	await settled();
	assert.deepEqual(undone, [{ target: 5, seq: 9 }]);
	assert.equal(h.log.asked.length, 0);
	assert.equal(h.log.noteQuestion.length, 0);
});

test("a do tap in a conversation goes to act, not to ask", async () => {
	const h = harness(conv());
	const acted: string[] = [];
	const deps = {
		...h.deps,
		act: async (_u: string, action: { type: string }) => {
			acted.push(action.type);
		},
	};
	const action = {
		type: "purchase_context",
		transactionId: "0b9d6f2c-3c1e-4a51-9d4b-1f2e3d4c5b6a",
		kind: "planned",
		note: null,
	};
	await conversationPostSend(
		ctx(JSON.stringify({ type: "do", action })),
		deps as unknown as Partial<ConversationDeps>,
	);
	await settled();
	assert.deepEqual(acted, ["purchase_context"]);
	assert.equal(h.log.asked.length, 0);
});
