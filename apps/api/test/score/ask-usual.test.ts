// #235: the answer a user usually gives for a category is suggested, from earlier days only.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PurchaseContextKind } from "@moosa/shared";
import { usualKind } from "../../src/lib/score/ask";
import { askSetFor } from "../../src/lib/score/index";
import { addDays, input, makeBuilder, steadyHistory } from "./helpers";

const D = "2026-11-30";
const GYM = { hoursBooked: 4, workout: true };

/** A late burger on D, plus earlier burgers (days back) on the given answers. */
function scenario(
	earlier: { back: number; kind: PurchaseContextKind | null }[],
) {
	const { b, add } = makeBuilder();
	steadyHistory(add, "2026-10-01", addDays(D, -1));
	add(D, "09:00", 1000, "coffee", "Espresso Embassy", GYM);
	const today = add(D, "23:10", 4500, "fast_food", "Burger King", GYM);
	const kinds: Record<string, PurchaseContextKind> = {};
	for (const e of earlier) {
		const id = add(
			addDays(D, -e.back),
			"13:00",
			3000,
			"fast_food",
			"Burger King",
			null,
		);
		if (e.kind) kinds[id] = e.kind;
	}
	return { i: input(b, D, { purchaseContext: kinds }), today, kinds };
}

test("two earlier days with the same answer make a usual suggestion", () => {
	const { i, today } = scenario([
		{ back: 3, kind: "treat" },
		{ back: 5, kind: "treat" },
	]);
	const item = askSetFor(i).find((a) => a.transactionId === today);
	assert.equal(item?.suggest, "treat");
	assert.equal(item?.suggestWhy, "usual");
	assert.equal(usualKind(i, "fast_food"), "treat");
});

test("one earlier answer or a split under 60% suggests nothing", () => {
	const one = scenario([{ back: 3, kind: "treat" }]);
	assert.equal(usualKind(one.i, "fast_food"), null);
	assert.equal(askSetFor(one.i)[0]?.suggest, undefined);
	const split = scenario([
		{ back: 3, kind: "treat" },
		{ back: 4, kind: "impulse" },
		{ back: 5, kind: "needed" },
	]);
	assert.equal(usualKind(split.i, "fast_food"), null);
	// 2 of 3 is 67%: enough.
	const most = scenario([
		{ back: 3, kind: "treat" },
		{ back: 4, kind: "treat" },
		{ back: 5, kind: "needed" },
	]);
	assert.equal(usualKind(most.i, "fast_food"), "treat");
});

test("never from the same day, and a missing category gives nothing", () => {
	const { i, today } = scenario([{ back: 3, kind: "treat" }]);
	const sameDay = {
		...i,
		purchaseContext: { ...i.purchaseContext, [today]: "treat" as const },
	};
	assert.equal(usualKind(sameDay, "fast_food"), null);
	assert.equal(usualKind(i, null), null);
	assert.equal(usualKind(i, "bars"), null);
});

test("a hard-day ask band still says hard_day, over a usual answer", () => {
	const { i, today } = scenario([
		{ back: 3, kind: "treat" },
		{ back: 5, kind: "treat" },
	]);
	const item = askSetFor({ ...i, hardDay: { [today]: { band: "ask" } } }).find(
		(a) => a.transactionId === today,
	);
	assert.equal(item?.suggest, "rough_day");
	assert.equal(item?.suggestWhy, "hard_day");
});
