import assert from "node:assert/strict";
import { test } from "node:test";
import {
	askEnvelope,
	confirmMessage,
	demoNudgeSchema,
	isGoalAction,
	moosaActionSchema,
	moosaAnswerSchema,
	moosaMessageSchema,
	moosaProposalSchema,
	PURCHASE_CONTEXT_KINDS,
	PURCHASE_CONTEXT_LABELS,
	parseMoosaCard,
	parseUserMessage,
	pushTokenSchema,
} from "../src/index";

const ID = "00000000-0000-4000-8000-000000000001";

test("a Moosa message parses", () => {
	const m = {
		v: 1,
		id: "00000000-0000-4000-8000-000000000001",
		kind: "nudge",
		body: "Hi",
		goalWords: null,
		evidence: "4 of your last 5 long Tuesdays",
		createdAt: "2026-12-01T16:15:00.000Z",
	};
	assert.equal(moosaMessageSchema.safeParse(m).success, true);
});

test("a DM notification is not a Moosa message", () => {
	assert.equal(
		moosaMessageSchema.safeParse({ roomId: "r", senderId: "u", seq: 3 })
			.success,
		false,
	);
});

test("push token format", () => {
	assert.equal(
		pushTokenSchema.safeParse({ token: "ExponentPushToken[abc]" }).success,
		true,
	);
	assert.equal(pushTokenSchema.safeParse({ token: "abc" }).success, false);
});

test("demo nudge accepts an offset datetime", () => {
	assert.equal(
		demoNudgeSchema.safeParse({ at: "2026-12-01T17:15:00+01:00" }).success,
		true,
	);
});

test("demo nudge accepts the tuesday moment only", () => {
	assert.equal(demoNudgeSchema.safeParse({ moment: "tuesday" }).success, true);
	assert.equal(demoNudgeSchema.safeParse({ moment: "friday" }).success, false);
});

test("an answer without a reason still parses", () => {
	const a = moosaAnswerSchema.parse({ type: "answer", body: "Hi" });
	assert.equal(a.reason, undefined);
	assert.equal(a.suggestions, undefined);
});

test("a reason and suggestions come through", () => {
	const a = moosaAnswerSchema.parse({
		type: "answer",
		body: "Hi",
		reason: "off_topic",
		suggestions: ["How did this week go?"],
	});
	assert.equal(a.reason, "off_topic");
	assert.deepEqual(a.suggestions, ["How did this week go?"]);
});

test("an unknown reason or bad suggestions never hide the body", () => {
	const a = moosaAnswerSchema.parse({
		type: "answer",
		body: "Hi",
		reason: "something_new",
		suggestions: ["a", "b", "c", "d"],
	});
	assert.equal(a.body, "Hi");
	assert.equal(a.reason, undefined);
	assert.equal(a.suggestions, undefined);
});

test("a card, a tap and a result parse; anything else is null", () => {
	const card = {
		type: "proposal",
		asked: 7,
		body: "Save this?",
		title: "Wolt · 4 890 Ft · yesterday",
		detail: "Planned it",
		confirm: "Save it",
		action: {
			type: "purchase_context",
			transactionId: "00000000-0000-4000-8000-000000000001",
			kind: "planned",
			note: null,
		},
	};
	assert.equal(parseMoosaCard(JSON.stringify(card))?.type, "proposal");
	assert.equal(parseMoosaCard('{"type":"confirm","seq":8}')?.type, "confirm");
	assert.equal(
		parseMoosaCard(
			'{"type":"result","seq":8,"ok":false,"body":"x","action":null}',
		)?.type,
		"result",
	);
	const { asked: _, ...noAsked } = card;
	assert.equal(parseMoosaCard(JSON.stringify(noAsked)), null);
	assert.equal(parseMoosaCard("yesterday's Wolt was planned"), null);
	assert.equal(parseMoosaCard('{"type":"answer","body":"Hi"}'), null);
	assert.equal(parseMoosaCard('{"type":"confirm","seq":-1}'), null);
});

test("clarify is a reason, and the labels cover every kind", () => {
	assert.equal(
		moosaAnswerSchema.parse({
			type: "answer",
			body: "Which?",
			reason: "clarify",
		}).reason,
		"clarify",
	);
	assert.deepEqual(
		Object.keys(PURCHASE_CONTEXT_LABELS).sort(),
		[...PURCHASE_CONTEXT_KINDS].sort(),
	);
	assert.equal(PURCHASE_CONTEXT_LABELS.treat, "A treat, on purpose");
});

test("each new action parses with its minimal object", () => {
	const actions = [
		{ type: "payment_set", side: "out", id: ID },
		{
			type: "rule_set",
			like: { side: "in", id: ID },
			category: "gift",
			note: null,
		},
		{ type: "split", transactionId: ID, moneyInId: null, amount: "12.5" },
		{ type: "split_remove", splitId: ID },
		{ type: "group_set", groupId: ID, name: "Flatmates" },
		{ type: "checkin_set", date: "2026-12-05", feel: null, tags: [] },
		{
			type: "purchase_add",
			amount: { amount: "1290", currency: "HUF" },
			merchant: "Bakery",
			category: null,
			date: "2026-12-05",
		},
		{ type: "purchase_remove", transactionId: ID },
		{ type: "budget_set", amount: null, currency: "HUF" },
		{ type: "purchase_context", transactionId: ID, kind: null, note: null },
		{ type: "pattern_answer", patternId: ID, verdict: "none", restore: true },
	];
	for (const a of actions)
		assert.equal(moosaActionSchema.safeParse(a).success, true, a.type);
});

test("a wrong action is refused", () => {
	assert.equal(
		moosaActionSchema.safeParse({
			type: "split",
			transactionId: ID,
			moneyInId: null,
			amount: "12,5",
		}).success,
		false,
	);
	assert.equal(
		moosaActionSchema.safeParse({ type: "group_set", groupId: ID, name: " " })
			.success,
		false,
	);
	assert.equal(
		moosaActionSchema.safeParse({
			type: "payment_set",
			side: "out",
			id: ID,
			note: "x".repeat(281),
		}).success,
		false,
	);
});

test("do and undo messages parse", () => {
	assert.equal(
		parseMoosaCard(
			'{"type":"do","action":{"type":"budget_set","amount":300000,"currency":"HUF"}}',
		)?.type,
		"do",
	);
	assert.equal(parseMoosaCard('{"type":"undo","seq":7}')?.type, "undo");
	assert.equal(parseMoosaCard('{"type":"undo","seq":-1}'), null);
});

test("an old result parses, and a result can carry its undo", () => {
	assert.equal(
		parseMoosaCard(
			'{"type":"result","seq":3,"ok":true,"body":"Done.","action":"goal_add"}',
		)?.type,
		"result",
	);
	const r = parseMoosaCard(
		JSON.stringify({
			type: "result",
			seq: 4,
			ok: true,
			body: "Split.",
			action: "split",
			undo: { type: "split_remove", splitId: ID },
			stamp: "2026-12-06T10:00:00.000Z",
		}),
	);
	assert.equal(r?.type === "result" && r.undo?.type, "split_remove");
	assert.equal(
		moosaProposalSchema.safeParse({
			type: "proposal",
			asked: 5,
			body: "Undo?",
			title: "Split",
			detail: null,
			confirm: "Undo",
			action: { type: "split_remove", splitId: ID },
			undoes: 4,
		}).success,
		true,
	);
});

test("no action carries a counterparty key, and only goal actions are goal actions", () => {
	const rule = moosaActionSchema.options.find(
		(o) => o.shape.type.value === "rule_set",
	);
	assert.ok(rule);
	assert.equal(Object.keys(rule.shape).includes("key"), false);
	for (const o of moosaActionSchema.options)
		assert.equal(Object.keys(o.shape).includes("key"), false);
	assert.equal(isGoalAction("split"), false);
	assert.equal(isGoalAction("goal_update"), true);
});

test("an ask envelope round-trips, anything else is plain text", () => {
	const viewing = {
		screen: "purchase" as const,
		label: "Wolt · 4 890 Ft",
		transactionId: "11111111-1111-4111-8111-111111111111",
		date: "2026-12-04",
	};
	const env = askEnvelope("was this planned?", viewing);
	assert.deepEqual(parseUserMessage(env), {
		text: "was this planned?",
		viewing,
	});
	assert.equal(parseMoosaCard(env), null);
	for (const content of [
		"why was yesterday red?",
		"{",
		"null",
		"42",
		'{"type":"confirm","seq":3}',
		'{"type":"ask","text":"hi"}',
		'{"type":"ask","text":"hi","viewing":{"screen":"nowhere","label":"x"}}',
		'{"type":"ask","text":"hi","viewing":{"screen":"day","label":"x","date":"5 Dec"}}',
		'{"type":"ask","text":"hi","viewing":{"screen":"purchase","label":"x","transactionId":"nope"}}',
		'{"type":"ask","text":"hi","viewing":{"screen":"today","label":"  "}}',
	])
		assert.deepEqual(parseUserMessage(content), {
			text: content,
			viewing: null,
		});
});

test("a confirm may carry the edited goal, and old confirms stay valid", () => {
	const goal = {
		type: "limit" as const,
		originalWords: "less delivery",
		subject: "delivery",
		cap: { amount: "8000", currency: "HUF" },
		period: "week" as const,
	};
	assert.equal(confirmMessage(8), '{"type":"confirm","seq":8}');
	assert.equal(confirmMessage(8, null), '{"type":"confirm","seq":8}');
	assert.deepEqual(parseMoosaCard(confirmMessage(8)), {
		type: "confirm",
		seq: 8,
	});
	assert.deepEqual(parseMoosaCard(confirmMessage(8, goal)), {
		type: "confirm",
		seq: 8,
		goal,
	});
	// An unfinished goal is still a confirm: the server refuses it calmly
	// instead of reading it as a question.
	const half = parseMoosaCard('{"type":"confirm","seq":8,"goal":{"type":"x"}}');
	assert.equal(half?.type, "confirm");
	assert.deepEqual(half?.type === "confirm" && half.goal, { type: "x" });
});

test("an answer body of 1200 passes and 1201 fails", () => {
	assert.equal(
		moosaAnswerSchema.safeParse({ type: "answer", body: "a".repeat(1200) })
			.success,
		true,
	);
	assert.equal(
		moosaAnswerSchema.safeParse({ type: "answer", body: "a".repeat(1201) })
			.success,
		false,
	);
});
