import assert from "node:assert/strict";
import { test } from "node:test";
import { type NowContext, summarizeNow } from "../../src/lib/moosa/now";
import { nudgeGate } from "../../src/lib/moosa/rules";

function now(overrides: {
	goals?: number;
	nudgesToday?: number;
	matched?: number;
	of?: number;
}): NowContext {
	const base = summarizeNow(
		{
			goals: [],
			transactions: [],
			events: [],
			workouts: [],
			nudgesToday: 0,
		},
		new Date("2026-12-01T17:15:00+01:00"),
	);
	return {
		...base,
		goals: Array.from({ length: overrides.goals ?? 1 }, (_, i) => ({
			id: `g${i}`,
			type: "save_toward" as const,
			words: "save more",
		})),
		nudgesToday: overrides.nudgesToday ?? 0,
		similar: {
			matched: overrides.matched ?? 4,
			of: overrides.of ?? 5,
			outcome: "food",
			label: "4 of your last 5 Tuesdays",
			longDay: false,
		},
	};
}

test("passes with 4 of 5 matched evidence", () => {
	assert.deepEqual(nudgeGate(now({ matched: 4, of: 5 })), { ok: true });
});

test("passes with 3 of 5 matched evidence", () => {
	assert.deepEqual(nudgeGate(now({ matched: 3, of: 5 })), { ok: true });
});

test("blocks with no_evidence at 2 of 5", () => {
	assert.deepEqual(nudgeGate(now({ matched: 2, of: 5 })), {
		ok: false,
		reason: "no_evidence",
	});
});

test("blocks with no_evidence at 3 of 6 (share 0.5)", () => {
	assert.deepEqual(nudgeGate(now({ matched: 3, of: 6 })), {
		ok: false,
		reason: "no_evidence",
	});
});

test("blocks with no_evidence at 0 of 0", () => {
	assert.deepEqual(nudgeGate(now({ matched: 0, of: 0 })), {
		ok: false,
		reason: "no_evidence",
	});
});

test("blocks with daily_limit at nudgesToday 2 even with good evidence", () => {
	assert.deepEqual(nudgeGate(now({ nudgesToday: 2, matched: 5, of: 5 })), {
		ok: false,
		reason: "daily_limit",
	});
});

test("no_goals wins over everything", () => {
	assert.deepEqual(
		nudgeGate(now({ goals: 0, nudgesToday: 2, matched: 0, of: 0 })),
		{ ok: false, reason: "no_goals" },
	);
});
