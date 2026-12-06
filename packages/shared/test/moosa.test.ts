import assert from "node:assert/strict";
import { test } from "node:test";
import {
	askEnvelope,
	confirmMessage,
	demoNudgeSchema,
	moosaAnswerSchema,
	moosaMessageSchema,
	PURCHASE_CONTEXT_KINDS,
	PURCHASE_CONTEXT_LABELS,
	parseMoosaCard,
	parseUserMessage,
	pushTokenSchema,
} from "../src/index";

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
