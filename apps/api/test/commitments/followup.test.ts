import assert from "node:assert/strict";
import { test } from "node:test";
import {
	followupLine,
	outcomeOf,
	promiseWords,
	type StoredStep,
} from "../../src/lib/commitments/followup";
import { reminderBody, remindTick } from "../../src/lib/commitments/remind";
import { commitmentLines, stepKey } from "../../src/lib/commitments/service";

const kfc = (night = true, amount = 2490) => ({
	id: "a",
	name: "KFC",
	amount,
	category: "fast_food",
	night,
});
const wait: StoredStep = {
	kind: "wait",
	merchant: "KFC",
	contributor: "spending_rhythm",
	text: "let one purchase like KFC wait a day.",
};
const part = (value: number | null) => [
	{
		key: "spending_rhythm" as const,
		value,
		weight: 0.3,
		reason: "r",
		transactionIds: [],
	},
];
const base = { currency: "HUF", forDate: "2026-12-05", today: "2026-12-06" };

test("a kept step says so, with the points it earned", () => {
	const out = followupLine({
		...base,
		step: wait,
		day: { purchases: [], contributors: part(68) },
		before: 62,
		said: null,
	});
	assert.equal(
		out.text,
		"Yesterday you said you'd let KFC wait a day. You did: +6 on Spending rhythm.",
	);
	assert.equal(out.outcome, "kept");
	assert.equal(out.gain, 6);
});

test("a missed step is never a verdict", () => {
	const out = followupLine({
		...base,
		step: wait,
		day: { purchases: [kfc()], contributors: part(40) },
		before: 62,
		said: null,
	});
	assert.equal(out.outcome, "missed");
	assert.doesNotMatch(out.text, /fail|bad|overspent|warning|·/i);
	assert.match(out.text, /Not this time, and that's okay\./);
});

test("what the data can't tell is asked, and the answer counts", () => {
	const plan: StoredStep = {
		kind: "plan_morning",
		merchant: "Wolt",
		contributor: "conscious_choices",
		text: "if Wolt is on the cards, plan it in the morning.",
	};
	const day = {
		purchases: [{ ...kfc(false), name: "Wolt", category: "delivery" }],
		contributors: [],
	};
	const asked = followupLine({
		...base,
		step: plan,
		day,
		before: null,
		said: null,
	});
	assert.equal(asked.ask, true);
	assert.equal(
		asked.text,
		"Yesterday you said you'd plan Wolt in the morning. Did you?",
	);
	const yes = followupLine({
		...base,
		step: plan,
		day,
		before: null,
		said: "yes",
	});
	assert.equal(yes.outcome, "kept");
	assert.equal(
		yes.text,
		"Yesterday you said you'd plan Wolt in the morning. Nice work.",
	);
});

test("each kind of step is checked against the day", () => {
	const day = (purchases: ReturnType<typeof kfc>[]) => ({
		purchases,
		contributors: [],
	});
	assert.equal(
		outcomeOf(
			{
				kind: "decide_before",
				merchant: "KFC",
				hour: 22,
				contributor: "conscious_choices",
				text: "",
			},
			day([kfc(false)]),
		),
		"kept",
	);
	assert.equal(
		outcomeOf(
			{
				kind: "under",
				subject: "fast_food",
				amount: 3000,
				contributor: "goals",
				text: "",
			},
			day([kfc(false, 2000), kfc(false, 1500)]),
		),
		"missed",
	);
	assert.equal(
		outcomeOf(
			{ kind: "day_off", subject: "fast_food", contributor: "goals", text: "" },
			day([]),
		),
		"kept",
	);
	assert.equal(
		promiseWords(
			{
				kind: "under",
				subject: "fast_food",
				amount: 3000,
				contributor: "goals",
				text: "",
			},
			"HUF",
		).replace(/\s/g, " "),
		"keep fast food under 3 000 Ft",
	);
	assert.equal(
		promiseWords(
			{ kind: "free", text: "Cook at home tonight.", contributor: null },
			"HUF",
		),
		"cook at home tonight",
	);
	assert.equal(stepKey(wait), "wait:kfc");
});

test("an older day is named by its weekday", () => {
	const out = followupLine({
		...base,
		forDate: "2026-12-03",
		step: wait,
		day: { purchases: [], contributors: [] },
		before: null,
		said: null,
	});
	assert.equal(
		out.text,
		"On Thursday you said you'd let KFC wait a day. You did.",
	);
});

test("what Moosa knows reads like a sentence", () => {
	const lines = commitmentLines([
		{
			id: "1",
			answer: "try",
			step: wait as never,
			text: "",
			forDate: "2026-12-05",
			outcome: "kept",
			reason: null,
		},
		{
			id: "2",
			answer: "not_for_me",
			step: wait as never,
			text: "",
			forDate: "2026-12-04",
			outcome: null,
			reason: "not_realistic",
		},
	]);
	assert.equal(
		lines[0].text,
		"You said you'd let KFC wait a day on Saturday 5 Dec.",
	);
	assert.equal(lines[0].evidence, "You did it.");
	assert.equal(lines[1].text, "Not for you: let KFC wait a day.");
});

test("the evening reminder goes once, at 18:00, within the nudge limit", async () => {
	assert.equal(reminderBody(wait), "Still on for today: let KFC wait a day?");
	const pushed: string[] = [];
	const deps = {
		due: async () => [
			{ id: "c1", userId: "u1", step: wait },
			{ id: "c2", userId: "u2", step: wait },
		],
		nudgesToday: async (u: string) => (u === "u2" ? 9 : 0),
		claim: async () => true,
		push: async (u: string, p: { body: string }) => {
			pushed.push(`${u}: ${p.body}`);
			return 1;
		},
	};
	assert.equal(await remindTick(new Date("2026-12-06T15:00:00Z"), deps), 0);
	assert.equal(await remindTick(new Date("2026-12-06T17:10:00Z"), deps), 1);
	assert.deepEqual(pushed, ["u1: Still on for today: let KFC wait a day?"]);
});
