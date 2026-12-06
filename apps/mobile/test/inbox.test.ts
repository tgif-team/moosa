import assert from "node:assert/strict";
import { test } from "node:test";
import {
	actionFor,
	awaitingAnswer,
	clearedLine,
	confirmKey,
	doKey,
	emptySuggestions,
	goalHash,
	hintItem,
	latestRefreshSeq,
	questionBefore,
	resultFor,
	SEPARATOR_GAP_MS,
	scheduleRefresh,
	separatorKeys,
	separatorLabel,
	thinkingLine,
	threadItems,
	touchedBy,
	undoKey,
} from "../lib/inbox.ts";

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

test("threadItems carries an answer's deck opener and drops an unknown one", () => {
	const item = (open: string) =>
		threadItems(
			[
				{
					seq: 3,
					senderId: "moosa",
					content: JSON.stringify({ type: "answer", body: "Sure.", open }),
				},
			],
			"u1",
		)[0];
	assert.equal(item("questions")?.open, "questions");
	assert.equal(item("nope")?.open, undefined);
	assert.equal(item("nope")?.body, "Sure.");
});

test("threadItems carries the reason and suggestions of an answer", () => {
	const content = JSON.stringify({
		type: "answer",
		body: "No.",
		reason: "off_topic",
		suggestions: ["How did this week go?"],
	});
	assert.deepEqual(
		threadItems([{ seq: 2, senderId: "moosa", content }], "u1"),
		[
			{
				key: "2",
				seq: 2,
				from: "moosa",
				kind: "answer",
				body: "No.",
				reason: "off_topic",
				suggestions: ["How did this week go?"],
			},
		],
	);
	const unknown = JSON.stringify({
		type: "answer",
		body: "Hm.",
		reason: "brand_new",
	});
	assert.deepEqual(
		threadItems([{ seq: 3, senderId: "moosa", content: unknown }], "u1"),
		[{ key: "3", seq: 3, from: "moosa", kind: "answer", body: "Hm." }],
	);
});

test("actionFor picks the one next step that fits", () => {
	assert.deepEqual(actionFor("ai_off"), {
		kind: "settings",
		label: "Open Settings",
	});
	assert.deepEqual(actionFor("today_pending"), {
		kind: "today",
		label: "Open Today",
	});
	assert.deepEqual(actionFor("unavailable"), {
		kind: "retry",
		label: "Try again",
	});
	// One Moosa (#236): goal changes happen in the same conversation.
	assert.equal(actionFor("goal"), null);
	assert.equal(actionFor("off_topic"), null);
	assert.equal(actionFor("answered"), null);
	assert.equal(actionFor(undefined), null);
});

test("questionBefore finds what to send again", () => {
	const items = threadItems(
		[
			{ seq: 1, senderId: "u1", content: "first" },
			answer(2),
			{ seq: 3, senderId: "u1", content: "second" },
			answer(4),
		],
		"u1",
	);
	assert.equal(questionBefore(items, 4), "second");
	assert.equal(questionBefore(items, 2), "first");
	assert.equal(questionBefore(items, 1), null);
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

const at = (seq: number, ms: number) => ({
	...answer(seq),
	time: new Date(ms).toISOString(),
});
const T0 = Date.UTC(2026, 11, 5, 10, 0, 0);

test("threadItems carries the time only when the message has one", () => {
	const items = threadItems([at(1, T0), answer(2)], "u1");
	assert.equal(items[0]?.time, new Date(T0).toISOString());
	assert.equal(Object.hasOwn(items[1] ?? {}, "time"), false);
});

test("separatorKeys marks the first item and every gap of the constant", () => {
	const items = threadItems(
		[
			at(1, T0),
			at(2, T0 + SEPARATOR_GAP_MS - 1),
			at(3, T0 + 2 * SEPARATOR_GAP_MS - 1),
			at(4, T0 + 2 * SEPARATOR_GAP_MS),
		],
		"u1",
	);
	assert.deepEqual([...separatorKeys(items)], ["1", "3"]);
	assert.deepEqual([...separatorKeys([])], []);
});

test("separatorKeys skips items without a readable time", () => {
	const items = threadItems(
		[answer(1), { ...answer(2), time: "nope" }, at(3, T0), at(4, T0 + 1000)],
		"u1",
	);
	assert.deepEqual([...separatorKeys(items)], ["3"]);
});

test("separatorLabel names today, yesterday and older days", () => {
	const now = new Date(2026, 11, 5, 18, 30);
	const clock = (d: Date) =>
		d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	const day = (d: Date, year = false) =>
		d.toLocaleDateString(undefined, {
			month: "short",
			day: "numeric",
			...(year && { year: "numeric" }),
		});
	const today = new Date(2026, 11, 5, 0, 5);
	const yesterday = new Date(2026, 11, 4, 23, 55);
	const older = new Date(2026, 11, 3, 14, 5);
	const lastYear = new Date(2025, 11, 3, 14, 5);
	assert.equal(separatorLabel(today.toISOString(), now), clock(today));
	assert.equal(
		separatorLabel(yesterday.toISOString(), now),
		`Yesterday ${clock(yesterday)}`,
	);
	assert.equal(
		separatorLabel(older.toISOString(), now),
		`${day(older)}, ${clock(older)}`,
	);
	assert.equal(
		separatorLabel(lastYear.toISOString(), now),
		`${day(lastYear, true)}, ${clock(lastYear)}`,
	);
	assert.match(separatorLabel(older.toISOString(), now), /3/);
});

test("hintItem keeps the hints of the newest answer until the user writes", () => {
	const refusal = {
		seq: 2,
		senderId: "moosa",
		content: JSON.stringify({
			type: "answer",
			body: "No.",
			reason: "off_topic",
			suggestions: ["How did this week go?"],
		}),
	};
	const retry = {
		seq: 2,
		senderId: "moosa",
		content: JSON.stringify({
			type: "answer",
			body: "Later.",
			reason: "unavailable",
		}),
	};
	const nudge = {
		seq: 3,
		senderId: "moosa",
		content: JSON.stringify({
			v: 1,
			id: "00000000-0000-4000-8000-000000000001",
			kind: "nudge",
			body: "Long day?",
			goalWords: null,
			evidence: null,
			createdAt: "2026-12-05T10:00:00.000Z",
		}),
	};
	const mine = (seq: number) => ({ seq, senderId: "u1", content: "Why?" });
	const hint = (m: Parameters<typeof threadItems>[0]) =>
		hintItem(threadItems(m, "u1"))?.seq ?? null;
	assert.equal(hint([mine(1), refusal]), 2);
	assert.equal(hint([mine(1), retry]), 2);
	assert.equal(hint([mine(1), refusal, nudge]), 2);
	assert.equal(hint([mine(1), refusal, nudge, mine(4)]), null);
	assert.equal(hint([mine(1), refusal, answer(5)]), null);
	assert.equal(hint([mine(1), answer(2)]), null);
	assert.equal(hint([nudge]), null);
	assert.equal(hint([]), null);
});

test("a clean clear needs no line", () => {
	assert.equal(clearedLine({ cleared: 12, failed: 0 }), null);
	assert.equal(clearedLine({ cleared: 0, failed: 0 }), null);
});

test("a partial clear says how many stayed", () => {
	assert.equal(
		clearedLine({ cleared: 9, failed: 3 }),
		"Cleared 9. 3 could not be removed.",
	);
});

const ID = "11111111-1111-4111-8111-111111111111";
const context = {
	type: "purchase_context",
	transactionId: ID,
	kind: "planned",
	note: null,
};
const goalRemove = { type: "goal_remove", goalId: ID };
const proposal = (
	seq: number,
	asked: number,
	time?: string,
	action: object = context,
) => ({
	seq,
	senderId: "moosa",
	...(time && { time }),
	content: JSON.stringify({
		type: "proposal",
		asked,
		body: "Save it?",
		title: "Wolt, 4 200 Ft",
		detail: null,
		confirm: "Save it",
		action,
	}),
});
const result = (
	seq: number,
	of: number,
	ok: boolean,
	extra: { undo?: object | null; undid?: number; time?: string } = {},
) => {
	const { time, ...rest } = extra;
	return {
		seq,
		senderId: "moosa",
		...(time && { time }),
		content: JSON.stringify({
			type: "result",
			seq: of,
			ok,
			body: ok ? "Saved." : "Nope.",
			action: "purchase_context",
			...rest,
		}),
	};
};
const tap = (seq: number, of: number) => ({
	seq,
	senderId: "u1",
	content: JSON.stringify({ type: "confirm", seq: of }),
});

test("a proposal is a card, a tap is no bubble, a result closes the card", () => {
	const items = threadItems(
		[proposal(4, 3), tap(5, 4), result(6, 4, true)],
		"u1",
	);
	assert.deepEqual(
		items.map((i) => i.kind),
		["proposal", "answer"],
	);
	assert.equal(items[0]?.card?.state, "done");
	assert.equal(
		threadItems([proposal(4, 3), result(6, 4, false)], "u1")[0]?.card?.state,
		"failed",
	);
	assert.equal(
		threadItems([proposal(4, 3), result(6, 4, false)], "u1")[0]?.card?.results,
		1,
	);
});

test("a goal card from an earlier question, or any card over a day old, is closed", () => {
	const now = new Date("2026-12-06T12:00:00Z");
	const goal = (seq: number, asked: number) =>
		proposal(seq, asked, undefined, goalRemove);
	assert.equal(
		threadItems([goal(4, 3), goal(8, 7)], "u1")[0]?.card?.state,
		"closed",
	);
	assert.equal(
		threadItems([goal(4, 3), goal(5, 3)], "u1")[0]?.card?.state,
		"open",
	);
	assert.equal(
		threadItems([goal(4, 3), proposal(8, 7)], "u1")[0]?.card?.state,
		"open",
	);
	assert.equal(
		threadItems([proposal(4, 3, "2026-12-05T11:00:00Z")], "u1", now)[0]?.card
			?.state,
		"closed",
	);
	assert.equal(
		threadItems([proposal(4, 3, "2026-12-05T13:00:00Z")], "u1", now)[0]?.card
			?.state,
		"open",
	);
	assert.equal(
		threadItems([goal(4, 3), result(5, 4, true), goal(8, 7)], "u1")[0]?.card
			?.state,
		"done",
	);
});

test("a payment card and a later split card both stay open", () => {
	const payment = { type: "payment_set", side: "out", id: ID, note: "Ski" };
	const split = {
		type: "split",
		transactionId: ID,
		moneyInId: null,
		amount: null,
	};
	const items = threadItems(
		[proposal(6, 5, undefined, payment), proposal(10, 9, undefined, split)],
		"u1",
	);
	assert.deepEqual(
		items.map((i) => i.card?.state),
		["open", "open"],
	);
});

test("a result with an undo can be undone once, and only for a day", () => {
	const now = new Date("2026-12-06T12:00:00Z");
	const undo = { undo: context };
	assert.equal(threadItems([result(6, 4, true, undo)], "u1")[0]?.undo, "can");
	const undid = threadItems(
		[result(6, 4, true, undo), result(8, 7, true, { undid: 6 })],
		"u1",
	);
	assert.equal(undid[0]?.undo, "done");
	assert.equal(Object.hasOwn(undid[1] ?? {}, "undo"), false);
	assert.equal(
		threadItems(
			[result(6, 4, true, { ...undo, time: "2026-12-05T11:00:00Z" })],
			"u1",
			now,
		)[0]?.undo,
		undefined,
	);
	assert.equal(
		threadItems([result(6, 4, true, { undo: null })], "u1")[0]?.undo,
		undefined,
	);
	assert.equal(
		threadItems(
			[result(6, 4, true, undo), result(8, 7, false, { undid: 6 })],
			"u1",
		)[0]?.undo,
		"can",
	);
});

test("do and undo taps from the user are no bubbles", () => {
	const items = threadItems(
		[
			{
				seq: 3,
				senderId: "u1",
				content: JSON.stringify({ type: "do", action: goalRemove }),
			},
			{
				seq: 4,
				senderId: "u1",
				content: JSON.stringify({ type: "undo", seq: 2 }),
			},
		],
		"u1",
	);
	assert.deepEqual(items, []);
});

test("each Undo tap gets a new key, a double tap of one tap the same key", () => {
	const undoTap = (seq: number, of: number, senderId = "u1") => ({
		seq,
		senderId,
		content: JSON.stringify({ type: "undo", seq: of }),
	});
	assert.equal(
		undoKey([result(6, 4, true, { undo: context })], "u1", 6),
		"undo:6:0",
	);
	const thread = [
		result(6, 4, true, { undo: context }),
		undoTap(7, 6),
		result(8, 7, false, { undid: 6 }),
		undoTap(9, 6),
		undoTap(10, 12),
		undoTap(11, 6, "u2"),
		tap(13, 6),
	];
	assert.equal(undoKey(thread, "u1", 6), "undo:6:2");
	assert.equal(undoKey(thread, "u1", 6), undoKey(thread, "u1", 6));
	assert.equal(undoKey(thread, undefined, 6), "undo:6:0");
});

test("a do key is made per tap", () => {
	assert.equal(doKey("split", 1_700_000_000_000), "do:split:1700000000000");
	assert.notEqual(doKey("split", 1), doKey("split", 2));
	assert.notEqual(doKey("split", 1), doKey("payment_set", 1));
});

test("resultFor finds Moosa's result for a sent message", () => {
	const found = resultFor(
		[
			{ ...result(9, 5, true), senderId: "u1" },
			result(8, 7, true),
			result(10, 5, false),
		],
		5,
	);
	assert.equal(found?.ok, false);
	assert.equal(found?.body, "Nope.");
	assert.equal(resultFor([result(8, 7, true)], 5), null);
	assert.equal(resultFor([answer(6)], 5), null);
});

test("a pasted card from the user is only text", () => {
	const pasted = { ...proposal(4, 3), senderId: "u1" };
	assert.equal(threadItems([pasted], "u1")[0]?.kind, "message");
});

test("typing ends on a card, and a retry gets a new key", () => {
	assert.equal(awaitingAnswer(threadItems([proposal(4, 3)], "u1"), 3), false);
	assert.equal(confirmKey(4, 0), "confirm:4:0");
	assert.equal(confirmKey(4, 1), "confirm:4:1");
	assert.equal(confirmKey(4, 1, undefined), "confirm:4:1");
	assert.equal(confirmKey(4, 1, null), "confirm:4:1");
	assert.deepEqual(touchedBy("goal_remove"), ["goals", "review"]);
	assert.deepEqual(touchedBy(null), []);
	assert.deepEqual(touchedBy("split"), [
		"transactions",
		"review",
		"money",
		"knows",
	]);
	assert.deepEqual(touchedBy("group_set"), ["money", "knows"]);
	assert.deepEqual(touchedBy("checkin_set"), ["checkin", "review"]);
});

test("threadItems a noticed line is left out of the thread", () => {
	const content = JSON.stringify({
		v: 1,
		id: "00000000-0000-4000-8000-000000000001",
		kind: "noticed",
		body: "I noticed something: T. Is that you?",
		goalWords: null,
		evidence: "e",
		createdAt: "2026-12-05T10:00:00.000Z",
	});
	const items = threadItems([{ seq: 3, senderId: "moosa", content }], "u1");
	assert.deepEqual(items, []);
});

const base = {
	yesterdayScored: true,
	limitSubject: "food delivery",
	latestPurchase: { name: "Wolt", day: "yesterday" },
};

test("emptySuggestions keeps three chips, preferring yesterday, room, week", () => {
	assert.deepEqual(emptySuggestions(base), [
		"Why did yesterday score the way it did?",
		"How much room do I have left for food delivery?",
		"How did this week go?",
	]);
});

test("emptySuggestions drops what is not true for this user", () => {
	assert.deepEqual(
		emptySuggestions({ ...base, yesterdayScored: false, limitSubject: null }),
		["How did this week go?", "Wolt yesterday was planned"],
	);
	assert.deepEqual(
		emptySuggestions({
			yesterdayScored: false,
			limitSubject: null,
			latestPurchase: null,
		}),
		["How did this week go?"],
	);
});

test("scheduleRefresh invalidates the touched keys at each delay", () => {
	const timers: [() => void, number][] = [];
	const seen: string[] = [];
	scheduleRefresh(
		"pattern_answer",
		(k) => seen.push(k),
		[3, 10],
		(fn, ms) => timers.push([fn, ms]),
	);
	assert.deepEqual(
		timers.map(([, ms]) => ms),
		[3, 10],
	);
	assert.deepEqual(seen, []);
	for (const [fn] of timers) fn();
	assert.deepEqual(seen, ["patterns", "review", "patterns", "review"]);
});

test("threadItems shows the text of an ask envelope and what was open", () => {
	const content = JSON.stringify({
		type: "ask",
		text: "was this planned?",
		viewing: { screen: "purchase", label: "Wolt \u00b7 4 890 Ft" },
	});
	const items = threadItems(
		[
			{ seq: 1, senderId: "u1", content },
			{ seq: 2, senderId: "u1", content: "plain" },
		],
		"u1",
	);
	assert.deepEqual(items, [
		{
			key: "1",
			seq: 1,
			from: "me",
			kind: "message",
			body: "was this planned?",
			viewing: "Wolt \u00b7 4 890 Ft",
		},
		{ key: "2", seq: 2, from: "me", kind: "message", body: "plain" },
	]);
	assert.equal(questionBefore(items, 2), "was this planned?");
});

test("an edited confirm gets its own key, stable whatever the key order", () => {
	const goal = {
		type: "limit",
		originalWords: "less delivery",
		subject: "delivery",
		cap: { amount: "8000", currency: "HUF" },
		period: "week",
	};
	const reordered = {
		period: "week",
		cap: { currency: "HUF", amount: "8000" },
		subject: "delivery",
		originalWords: "less delivery",
		type: "limit",
	};
	const key = confirmKey(4, 1, goal);
	assert.match(key, /^confirm:4:1:[0-9a-z]{1,7}$/);
	assert.equal(confirmKey(4, 1, reordered), key);
	assert.notEqual(
		confirmKey(4, 1, { ...goal, cap: { amount: "9000", currency: "HUF" } }),
		key,
	);
	assert.notEqual(confirmKey(4, 0, goal), key);
	assert.equal(goalHash(goal), goalHash(reordered));
	assert.notEqual(goalHash([1, 2]), goalHash([2, 1]));
});

test("thinkingLine moves on as the wait grows and never runs out", () => {
	assert.equal(thinkingLine(0), "Thinking");
	assert.equal(thinkingLine(3_999), "Thinking");
	assert.equal(thinkingLine(4_000), "Looking through your purchases");
	assert.equal(thinkingLine(15_000), "Checking the numbers");
	assert.equal(thinkingLine(25_000), "Still on it, nearly there");
	assert.equal(thinkingLine(600_000), "This one is taking a while, hang on");
});
