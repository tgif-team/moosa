import assert from "node:assert/strict";
import { test } from "node:test";
import { type FinePattern, fineKinds } from "../../src/lib/review/fine";
import {
	addDays,
	at,
	GOAL_LIMIT,
	input,
	limitGoal,
	makeBuilder,
	steadyHistory,
} from "../score/helpers";

const D = "2026-11-30";
const FINE: FinePattern = {
	key: "deadline:delivery",
	category: "delivery",
	situation: {
		kind: "deadline",
		weekday: null,
		timeOfDay: null,
		label: "days before a deadline",
	},
};

function scenario() {
	const { b, add } = makeBuilder();
	steadyHistory(add, "2026-10-01", addDays(D, -5));
	const otherDay = add(addDays(D, -3), "19:00", 4000, "delivery", "Wolt", {});
	const delivery = add(D, "21:00", 5000, "delivery", "Wolt", {
		hoursBooked: 4,
		deadline: true,
	});
	const coffee = add(D, "09:00", 1000, "coffee", "Espresso Embassy", {
		hoursBooked: 4,
		deadline: true,
	});
	const i = input(b, D, { goals: [limitGoal] });
	return { i, delivery, coffee, otherDay };
}

test("a fine pattern covers its category in its situation, and nothing else", () => {
	const { i, delivery, coffee, otherDay } = scenario();
	const { kinds, labels } = fineKinds(i, [FINE]);
	assert.equal(kinds[delivery], "treat");
	assert.equal(labels[delivery], "days before a deadline");
	assert.equal(kinds[coffee], undefined);
	assert.equal(kinds[otherDay], undefined);
	assert.deepEqual(fineKinds(i, []), { kinds: {}, labels: {} });
});

test("an AI goal decision on the purchase does not hide it from the rule", () => {
	const { i, delivery } = scenario();
	const withMatch = { ...i, goalMatches: { [delivery]: [GOAL_LIMIT] } };
	assert.equal(fineKinds(withMatch, [FINE]).kinds[delivery], "treat");
});

test("a broken fine pattern is skipped and the good one still covers", () => {
	const { i, delivery } = scenario();
	const broken = {
		key: "a:broken",
		category: "delivery",
		situation: undefined,
	} as unknown as FinePattern;
	const { kinds } = fineKinds(i, [broken, FINE]);
	assert.equal(kinds[delivery], "treat");
	assert.deepEqual(fineKinds(i, [broken]), { kinds: {}, labels: {} });
});

test("a purchase made after a Pause is left out of the rule", () => {
	const { i, delivery, otherDay } = scenario();
	const paused = {
		...i,
		reflections: [
			{
				category: "delivery",
				alignment: "off_goal" as const,
				decision: "continued" as const,
				total: { amount: "5000", currency: "HUF" },
				reason: "",
				reflectedAt: at(D, "20:55"),
				transactionId: delivery,
			},
		],
	};
	const both = [
		FINE,
		{
			...FINE,
			key: "any",
			situation: { ...FINE.situation, kind: "long_since_food" as const },
		},
	];
	const { kinds, labels } = fineKinds(paused, both);
	assert.equal(kinds[delivery], undefined);
	assert.equal(labels[delivery], undefined);
	assert.equal(kinds[otherDay], "treat");
	assert.equal(fineKinds(i, [FINE]).kinds[delivery], "treat");
});

test("a hard-day excuse mark on the covered purchase does not change the result", () => {
	const { i, delivery } = scenario();
	const plain = fineKinds(i, [FINE]);
	const marked = fineKinds(
		{ ...i, hardDay: { [delivery]: { band: "excuse", reason: "long day" } } },
		[FINE],
	);
	assert.deepEqual(marked, plain);
	assert.equal(marked.kinds[delivery], "treat");
});

test("a broken fine pattern logs a warning naming its key", (t) => {
	const { i, delivery } = scenario();
	const warn = t.mock.method(console, "warn", () => {});
	const broken = {
		key: "a:broken",
		category: "delivery",
		situation: undefined,
	} as unknown as FinePattern;
	const { kinds } = fineKinds(i, [broken, FINE]);
	assert.equal(kinds[delivery], "treat");
	assert.ok(
		warn.mock.calls.some((c) => String(c.arguments[0]).includes("a:broken")),
		"warning names the broken key",
	);
});

test("fine patterns that cover nothing return empty", () => {
	const { i } = scenario();
	const noMatch: FinePattern = {
		...FINE,
		key: "deadline:fashion",
		category: "fashion",
	};
	assert.deepEqual(fineKinds(i, [noMatch]), { kinds: {}, labels: {} });
});
