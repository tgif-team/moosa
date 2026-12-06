import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanItem } from "@moosa/shared";
import { assignActuals } from "../../src/lib/days/compose";
import type { Spend } from "../../src/lib/days/estimate";

const huf = (n: number) => ({ amount: String(n), currency: "HUF" });
const item = (id: string, startMin: number, endMin: number): PlanItem => ({
	id,
	eventId: id,
	title: id,
	startMin,
	endMin,
	source: "calendar",
	estimate: {
		usual: null,
		low: null,
		high: null,
		basis: 0,
		extra: null,
		line: "No history yet.",
	},
	expected: huf(0),
	yours: false,
	goalIds: [],
	actual: huf(0),
});
const spend = (minutes: number, amount: number) =>
	({ minutes, amount, date: "2026-12-03", row: {} }) as Spend;

test("a purchase between two classes counts once, for the nearer one", () => {
	// Seminar 9:50–13:00, English 13:40–15:10; lunch at 13:42 sits in both windows.
	const seminar = item("seminar", 590, 780);
	const english = item("english", 820, 910);
	assignActuals(
		[seminar, english],
		[spend(596, 950), spend(822, 1790), spend(1337, 7280)],
		"HUF",
	);
	assert.deepEqual(seminar.actual, huf(950));
	assert.deepEqual(english.actual, huf(1790));
});

test("items without an actual (all day, spends) are left alone", () => {
	const any = {
		...item("lunch", 0, 0),
		startMin: null,
		endMin: null,
		actual: null,
	};
	assignActuals([any], [spend(700, 1000)], "HUF");
	assert.equal(any.actual, null);
});
