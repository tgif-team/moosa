import assert from "node:assert/strict";
import { test } from "node:test";
import { moosaMessageSchema } from "@moosa/shared";
import type { NowContext } from "../../src/lib/moosa/now";
import type { NudgePlan } from "../../src/lib/moosa/nudge";
import {
	PURCHASE_FOLLOW_TASK,
	pauseBody,
	purchaseBody,
	type SpeakDeps,
	speak,
	speakLater,
} from "../../src/lib/moosa/speak";

const ROW = {
	id: "00000000-0000-4000-8000-0000000000aa",
	createdAt: new Date("2026-12-06T10:00:00Z"),
};

const tx = {
	id: "t1",
	amount: "-2800.00",
	currency: "HUF",
	merchantName: "Bistro X",
	category: "restaurants",
};

const nudge = {
	id: "n1",
	goalWords: "eat better on gym days",
	usualCategory: "delivery",
	goalId: "g1",
};

function fakes(over: Partial<SpeakDeps> = {}) {
	const calls = {
		inserted: [] as Record<string, unknown>[],
		delivered: [] as string[],
		outcomes: [] as [string, string][],
		seqs: [] as number[],
		decide: 0,
		ask: 0,
		composeForce: [] as boolean[],
	};
	const deps: Partial<SpeakDeps> = {
		loadOption: async () => null,
		findCheck: async () => ({ site: "wolt.com", decision: "left" }),
		findTransaction: async () => tx,
		openNudge: async () => null,
		setOutcome: async (id, o) => {
			calls.outcomes.push([id, o]);
		},
		insertMessage: async (r) => {
			calls.inserted.push(r as Record<string, unknown>);
			return ROW;
		},
		setSeq: async (_id, s) => {
			calls.seqs.push(s);
		},
		deliver: async (_u, c) => {
			calls.delivered.push(c);
			return 7;
		},
		decide: (async () => {
			calls.decide++;
			throw new Error("no decide");
		}) as unknown as SpeakDeps["decide"],
		ask: async () => {
			calls.ask++;
			return null;
		},
		loadNow: async () => ({}) as NowContext,
		...over,
	};
	return { deps, calls };
}

const loop = (choice: string, confidence: number) =>
	(async () => ({
		loop: { type: "choice", choice, confidence, probabilities: {} },
	})) as unknown as SpeakDeps["decide"];

const sendPlan: NudgePlan = {
	send: true,
	body: "Something filling?",
	goal: { id: "g1", words: "eat better on gym days" },
	evidence: "4 of 5 similar afternoons",
	decision: {
		gate: { ok: true },
		speak: 0.9,
		goal: { choice: "g1", confidence: 0.9 },
		threshold: 0.5,
		forced: false,
		text: "template",
		goalWords: "eat better on gym days",
		outcome: "delivery",
	},
};

test("pause left delivers fixed body without model calls", async () => {
	const { deps, calls } = fakes();
	const r = await speak("u1", { type: "reflection", checkId: "c1" }, {}, deps);
	assert.ok(r.sent && r.delivered);
	const msg = moosaMessageSchema.parse(JSON.parse(calls.delivered[0]));
	assert.equal(msg.body, "You left the wolt.com order. Nice pause.");
	assert.equal(msg.kind, "pause");
	assert.equal(calls.decide, 0);
	assert.equal(calls.ask, 0);
	assert.deepEqual(calls.seqs, [7]);
});

test("pause not found", async () => {
	const { deps } = fakes({ findCheck: async () => null });
	const r = await speak("u1", { type: "reflection", checkId: "c1" }, {}, deps);
	assert.deepEqual(r, { sent: false, reason: "not_found" });
});

test("purchase without open nudge uses purchaseBody", async () => {
	const { deps, calls } = fakes();
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.ok(r.sent);
	assert.equal(r.message.body, "Bistro X, 2 800 Ft");
	assert.equal(purchaseBody(tx), "Bistro X, 2 800 Ft");
	assert.equal(calls.decide, 0);
});

test("purchase followed sets outcome and uses ask body", async () => {
	const { deps, calls } = fakes({
		openNudge: async () => nudge,
		decide: loop("followed", 0.8),
		ask: async (task) => {
			assert.equal(task, PURCHASE_FOLLOW_TASK);
			return { body: 'Fits "eat better on gym days".' };
		},
	});
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.ok(r.sent);
	assert.deepEqual(calls.outcomes, [["n1", "followed"]]);
	assert.equal(r.message.body, 'Fits "eat better on gym days".');
	assert.equal(r.message.goalWords, "eat better on gym days");
});

test("purchase followed falls back to template when ask fails", async () => {
	const { deps } = fakes({
		openNudge: async () => nudge,
		decide: loop("followed", 0.8),
	});
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.ok(r.sent);
	assert.equal(r.message.body, 'That fits "eat better on gym days".');
});

test("purchase repeated marks ignored with neutral body", async () => {
	const { deps, calls } = fakes({
		openNudge: async () => nudge,
		decide: loop("repeated", 0.8),
	});
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.ok(r.sent);
	assert.deepEqual(calls.outcomes, [["n1", "ignored"]]);
	assert.equal(r.message.body, purchaseBody(tx));
	assert.doesNotMatch(r.message.body, /ignored|ignore|fail|blame/i);
});

test("duplicate insert does not deliver", async () => {
	const { deps, calls } = fakes({ insertMessage: async () => null });
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.deepEqual(r, { sent: false, reason: "duplicate" });
	assert.equal(calls.delivered.length, 0);
});

test("deliver failure resolves undelivered", async () => {
	const { deps, calls } = fakes({
		deliver: async () => {
			throw new Error("down");
		},
	});
	const r = await speak("u1", { type: "reflection", checkId: "c1" }, {}, deps);
	assert.ok(r.sent && !r.delivered);
	assert.equal(calls.seqs.length, 0);
});

test("seq write failure after delivery still resolves delivered", async () => {
	const { deps, calls } = fakes({
		setSeq: async () => {
			throw new Error("db down");
		},
	});
	const r = await speak("u1", { type: "reflection", checkId: "c1" }, {}, deps);
	assert.ok(r.sent && r.delivered);
	assert.equal(calls.delivered.length, 1);
});

test("long goal words still yield a valid purchase follow body", async () => {
	const long = "x".repeat(400);
	const { deps } = fakes({
		openNudge: async () => ({ ...nudge, goalWords: long }),
		decide: loop("followed", 0.8),
	});
	const r = await speak(
		"u1",
		{ type: "purchase", transactionId: "t1" },
		{},
		deps,
	);
	assert.ok(r.sent);
	moosaMessageSchema.parse(r.message);
});

test("demo nudge not sent when composer declines", async () => {
	const { deps, calls } = fakes({
		composeNudge: async () => ({
			send: false,
			reason: "no_evidence",
			decision: sendPlan.decision,
		}),
	});
	const r = await speak(
		"u1",
		{ type: "demo", at: "x", forced: true },
		{},
		deps,
	);
	assert.ok(!r.sent);
	assert.equal(r.reason, "no_evidence");
	assert.equal(calls.inserted.length, 0);
});

test("an overlong nudge body is cut to the schema limit", async () => {
	const { deps } = fakes({
		composeNudge: async () => ({ ...sendPlan, body: "y".repeat(400) }),
	});
	const r = await speak(
		"u1",
		{ type: "demo", at: "x", forced: false },
		{},
		deps,
	);
	assert.ok(r.sent);
	assert.equal(moosaMessageSchema.parse(r.message).body.length, 300);
});

test("demo nudge stores kind, evidence, goalId and goalWords", async () => {
	const { deps, calls } = fakes({ composeNudge: async () => sendPlan });
	const r = await speak(
		"u1",
		{ type: "demo", at: "x", forced: false },
		{},
		deps,
	);
	assert.ok(r.sent);
	const row = calls.inserted[0];
	assert.equal(row.kind, "nudge");
	assert.equal(row.evidence, "4 of 5 similar afternoons");
	assert.equal(row.goalId, "g1");
	assert.equal(
		(row.decision as Record<string, unknown>).goalWords,
		"eat better on gym days",
	);
});

test("open trigger never forces", async () => {
	const { deps, calls } = fakes({
		composeNudge: async (_n, o) => {
			calls.composeForce.push(o.force);
			return {
				send: false,
				reason: "daily_limit",
				decision: sendPlan.decision,
			};
		},
	});
	const r = await speak("u1", { type: "open" }, { force: true }, deps);
	assert.ok(!r.sent);
	assert.equal(r.reason, "daily_limit");
	assert.deepEqual(calls.composeForce, [false]);
	assert.equal(calls.inserted.length, 0);
	assert.equal(calls.delivered.length, 0);
});

test("pause left adds the kept line when the room is known", () => {
	assert.equal(
		pauseBody(
			"wolt.com",
			"left",
			"That keeps 4 890 Ft inside your delivery limit.",
		),
		"You left the wolt.com order. Nice pause. That keeps 4 890 Ft inside your delivery limit.",
	);
	assert.equal(
		pauseBody("wolt.com", "continued", "x"),
		"Saved your reason. Enjoy it.",
	);
});

test("a nudge carries the place option, and goes out without it on failure", async () => {
	const option = {
		placeId: "p1",
		name: "Bakery",
		price: { amount: "1400", currency: "HUF" },
		walkMinutes: 5,
		line: "Bakery near campus.",
	};
	const plan = {
		send: true,
		body: "Hi",
		goal: null,
		evidence: null,
		decision: { outcome: "fast_food" },
	} as unknown as NudgePlan;
	const run = (loadOption: SpeakDeps["loadOption"]) => {
		const { deps } = fakes({
			loadNow: async () => ({}) as NowContext,
			composeNudge: async () => plan,
			loadOption,
		});
		return speak("u1", { type: "open" }, {}, deps);
	};

	const withOption = await run(async () => option);
	assert.ok(withOption.sent);
	assert.deepEqual(moosaMessageSchema.parse(withOption.message).option, option);

	const without = await run(async () => {
		throw new Error("db down");
	});
	assert.ok(without.sent);
	assert.equal(without.message.option, undefined);
});

test("a position reaches the place pick and is not stored (#147)", async () => {
	const plan = {
		send: true,
		body: "Hi",
		goal: null,
		evidence: null,
		decision: { outcome: "fast_food" },
	} as unknown as NudgePlan;
	const seen: unknown[] = [];
	const { deps, calls } = fakes({
		loadNow: async () => ({}) as NowContext,
		composeNudge: async () => plan,
		loadOption: async (_u, _at, _c, position) => {
			seen.push(position);
			return null;
		},
	});
	const position = { lat: 47.488936, lng: 19.06059 };
	await speak(
		"u1",
		{ type: "demo", at: new Date().toISOString(), forced: true },
		{ force: true, position },
		deps,
	);
	assert.deepEqual(seen, [position]);
	assert.doesNotMatch(JSON.stringify(calls.inserted), /47\.48|19\.06|lat|lng/);
});

test("the open nudge passes the position on to the place pick (#147)", async () => {
	const plan = {
		send: true,
		body: "Hi",
		goal: null,
		evidence: null,
		decision: { outcome: "fast_food" },
	} as unknown as NudgePlan;
	const position = { lat: 47.488936, lng: 19.06059 };
	const seen = await new Promise((resolve) => {
		const { deps } = fakes({
			loadNow: async () => ({}) as NowContext,
			composeNudge: async () => plan,
			loadOption: async (_u, _at, _c, p) => {
				resolve(p);
				return null;
			},
		});
		speakLater("u1", { type: "open" }, { position }, deps);
	});
	assert.deepEqual(seen, position);
});
