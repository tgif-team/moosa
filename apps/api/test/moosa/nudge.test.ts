import assert from "node:assert/strict";
import { test } from "node:test";
import type { decide } from "../../src/lib/decide";
import type { NowContext } from "../../src/lib/moosa/now";
import {
	composeNudge,
	guardNudge,
	nudgeTemplate,
} from "../../src/lib/moosa/nudge";

const now: NowContext = {
	at: "2026-12-01T15:00:00.000Z",
	context: {
		hoursBooked: 6,
		lastEventEnd: "2026-12-01T14:00:00.000Z",
		workoutToday: true,
		hoursSinceLastFoodPurchase: 7,
		deadlineWithin48h: false,
		timeOfDay: "afternoon",
		weekday: "tue",
	},
	goals: [
		{ id: "g1", type: "swap", words: "eat better on gym days" },
		{ id: "g2", type: "limit", words: "spend less on delivery" },
	],
	spentToday: null,
	nudgesToday: 0,
	similar: {
		matched: 4,
		of: 5,
		outcome: "food_delivery",
		label: "4 of your last 5 long Tuesdays",
		longDay: true,
	},
};

const fakeDecide = (speak: number, choice: string, calls: unknown[] = []) =>
	(async (opts: { fallback: unknown }) => {
		calls.push(opts);
		return {
			speak: { type: "noul", noul: speak },
			goal: { type: "choice", choice, confidence: 0.89, probabilities: {} },
		};
	}) as unknown as typeof decide;

const ask = async () => ({
	body: 'Long day. Bistro instead? (You said: "eat better on gym days")',
});

test("sends with mistral text and goal", async () => {
	const plan = await composeNudge(
		now,
		{ force: false },
		{ decide: fakeDecide(0.63, "g1"), ask },
	);
	assert.ok(plan.send);
	assert.equal(plan.decision.text, "mistral");
	assert.equal(plan.goal?.words, "eat better on gym days");
	assert.equal(plan.evidence, "4 of your last 5 long Tuesdays");
});

test("clef says no", async () => {
	const plan = await composeNudge(
		now,
		{ force: false },
		{ decide: fakeDecide(0.1, "g1"), ask },
	);
	assert.equal(plan.send, false);
	if (!plan.send) assert.equal(plan.reason, "clef_said_no");
	assert.equal(plan.decision.speak, 0.1);
});

test("template when ask returns null", async () => {
	const plan = await composeNudge(
		now,
		{ force: false },
		{ decide: fakeDecide(0.63, "g1"), ask: async () => null },
	);
	assert.ok(plan.send);
	assert.equal(plan.decision.text, "template");
	assert.equal(plan.body, nudgeTemplate(now, "eat better on gym days"));
});

test("nudge template caps long goal words", () => {
	const body = nudgeTemplate(now, "x".repeat(400));
	assert.ok(body.length <= 300);
});

test("goal none still sends without goal", async () => {
	const plan = await composeNudge(
		now,
		{ force: false },
		{
			decide: fakeDecide(0.63, "none"),
			ask: async () => ({ body: "Long day. Bistro instead?" }),
		},
	);
	assert.ok(plan.send);
	assert.equal(plan.goal, null);
	assert.ok(!plan.body.includes("You said"));
});

const weak: NowContext = { ...now, similar: { ...now.similar, matched: 2 } };

test("gate fails without calling clef", async () => {
	const calls: unknown[] = [];
	const plan = await composeNudge(
		weak,
		{ force: false },
		{ decide: fakeDecide(0.9, "g1", calls), ask },
	);
	assert.equal(plan.send, false);
	if (!plan.send) assert.equal(plan.reason, "no_evidence");
	assert.equal(calls.length, 0);
});

test("force gets past clef's verdict and the daily limit", async () => {
	const calls: unknown[] = [];
	const plan = await composeNudge(
		{ ...now, nudgesToday: 2 },
		{ force: true },
		{ decide: fakeDecide(0.1, "g1", calls), ask },
	);
	assert.equal(calls.length, 1);
	assert.ok(plan.send);
	assert.equal(plan.decision.forced, true);
});

test("force does not get past goals, evidence or fine for me", async () => {
	const calls: unknown[] = [];
	for (const [blocked, reason] of [
		[{ ...now, goals: [] }, "no_goals"],
		[weak, "no_evidence"],
		[{ ...weak, nudgesToday: 2 }, "no_evidence"],
		[{ ...now, fine: ["food_delivery"] }, "marked_fine"],
	] as const) {
		const plan = await composeNudge(
			blocked as NowContext,
			{ force: true },
			{ decide: fakeDecide(0.9, "g1", calls), ask },
		);
		assert.equal(plan.send, false, reason);
		if (!plan.send) assert.equal(plan.reason, reason);
	}
	assert.equal(calls.length, 0);
});

test("clef down yields clef_said_no with speak 0", async () => {
	const plan = await composeNudge(
		now,
		{ force: false },
		{
			decide: (async (o: { fallback: unknown }) =>
				o.fallback) as unknown as typeof decide,
			ask,
		},
	);
	assert.equal(plan.send, false);
	if (!plan.send) assert.equal(plan.reason, "clef_said_no");
	assert.equal(plan.decision.speak, 0);
});

test("guardNudge", () => {
	const input = { evidence: "4 of your last 5 long Tuesdays" };
	assert.equal(guardNudge("a".repeat(201), input), false);
	assert.equal(guardNudge("One. Two. Three.", input), false);
	assert.equal(guardNudge("Something healthy?", input), false);
	assert.equal(guardNudge("About 2800 today.", input), false);
	assert.equal(guardNudge("It was 4 of your last 5.", input), true);
});

test("decision says what the evidence was", async () => {
	const plan = await composeNudge(
		{
			...now,
			similar: {
				matched: 2,
				of: 5,
				outcome: "fast_food",
				label: "2 of your last 5 long Tuesdays",
				longDay: true,
			},
		},
		{ force: false },
		{ decide: fakeDecide(0.9, "g1"), ask },
	);
	assert.equal(plan.send, false);
	if (!plan.send) assert.equal(plan.reason, "no_evidence");
	assert.deepEqual(plan.decision.similar, {
		matched: 2,
		of: 5,
		label: "2 of your last 5 long Tuesdays",
	});
});
