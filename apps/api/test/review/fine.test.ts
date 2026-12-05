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

// #182: a fine pattern covers a purchase only within the goal's limit.
// limitGoal: 15000 HUF a week (Mon-Sun), subject covers delivery.
// 30 Nov 2026 is a Monday.
function capScenario(
	buys: { date: string; amount: number; deadline: boolean }[],
	date = "2026-12-08",
	goals: (typeof limitGoal)[] = [limitGoal],
) {
	const { b, add } = makeBuilder();
	steadyHistory(add, "2026-10-01", addDays(D, -5));
	const ids = buys.map((x) =>
		add(x.date, "21:00", x.amount, "delivery", "Wolt", {
			hoursBooked: 4,
			deadline: x.deadline,
		}),
	);
	return { i: input(b, date, { goals }), ids };
}

test("under the weekly limit, covered purchases stay covered", () => {
	const { i, ids } = capScenario([
		{ date: "2026-12-01", amount: 5000, deadline: true },
		{ date: "2026-12-02", amount: 10000, deadline: true },
	]);
	const { kinds, labels } = fineKinds(i, [FINE]);
	for (const id of ids) {
		assert.equal(kinds[id], "treat");
		assert.equal(labels[id], "days before a deadline");
	}
});

test("the purchase that crosses the weekly limit is not covered, nor are later ones", () => {
	const { i, ids } = capScenario([
		{ date: "2026-12-01", amount: 9000, deadline: true },
		{ date: "2026-12-02", amount: 9000, deadline: true },
		{ date: "2026-12-03", amount: 1000, deadline: true },
	]);
	const { kinds, labels } = fineKinds(i, [FINE]);
	assert.equal(kinds[ids[0]], "treat");
	assert.equal(labels[ids[0]], "days before a deadline");
	for (const id of ids.slice(1)) {
		assert.equal(kinds[id], undefined);
		assert.equal(labels[id], undefined);
	}
});

test("a purchase exactly at the limit is still covered", () => {
	const { i, ids } = capScenario([
		{ date: "2026-12-01", amount: 9000, deadline: true },
		{ date: "2026-12-02", amount: 6000, deadline: true },
	]);
	const { kinds } = fineKinds(i, [FINE]);
	assert.equal(kinds[ids[0]], "treat");
	assert.equal(kinds[ids[1]], "treat");
});

test("a purchase that is not covered still adds to the week's total", () => {
	const { i, ids } = capScenario([
		{ date: "2026-12-01", amount: 12000, deadline: false },
		{ date: "2026-12-02", amount: 4000, deadline: true },
	]);
	const { kinds } = fineKinds(i, [FINE]);
	assert.equal(kinds[ids[0]], undefined);
	assert.equal(kinds[ids[1]], undefined);
	const under = capScenario([
		{ date: "2026-12-01", amount: 12000, deadline: false },
		{ date: "2026-12-02", amount: 3000, deadline: true },
	]);
	assert.equal(fineKinds(under.i, [FINE]).kinds[under.ids[1]], "treat");
});

test("the next week starts fresh", () => {
	const { i, ids } = capScenario([
		{ date: "2026-12-01", amount: 9000, deadline: true },
		{ date: "2026-12-02", amount: 9000, deadline: true },
		{ date: "2026-12-06", amount: 1000, deadline: true }, // Sunday, same week
		{ date: "2026-12-07", amount: 9000, deadline: true }, // next Monday
	]);
	const { kinds } = fineKinds(i, [FINE]);
	assert.equal(kinds[ids[0]], "treat");
	assert.equal(kinds[ids[1]], undefined);
	assert.equal(kinds[ids[2]], undefined);
	assert.equal(kinds[ids[3]], "treat");
});

test("without a limit goal on the category, the cap changes nothing", () => {
	const buys = [
		{ date: "2026-12-01", amount: 9000, deadline: true },
		{ date: "2026-12-02", amount: 9000, deadline: true },
	];
	for (const goals of [[], [{ ...limitGoal, subject: "clothes" }]]) {
		const { i, ids } = capScenario(buys, "2026-12-08", goals);
		const { kinds } = fineKinds(i, [FINE]);
		assert.equal(kinds[ids[0]], "treat");
		assert.equal(kinds[ids[1]], "treat");
	}
});
