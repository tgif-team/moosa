import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type SimilarEvent,
	type SimilarPurchase,
	shiftDay,
	similarDays,
} from "../../src/lib/patterns/similar";

const at = new Date("2026-12-01T17:15:00+01:00"); // a Tuesday
const tuesday = (back: number) => shiftDay("2026-12-01", -7 * back);
const local = (date: string, time: string) =>
	new Date(`${date}T${time}:00+01:00`);
const longClass = (date: string): SimilarEvent => ({
	kind: "class",
	startsAt: local(date, "08:00"),
	endsAt: local(date, "17:00"),
});

const events = [0, 1, 2, 3, 4, 5].map((i) => longClass(tuesday(i)));
const transactions: SimilarPurchase[] = [
	...[1, 2, 4, 5].map((i) => ({
		category: "fast_food",
		occurredAt: local(tuesday(i), "17:24"),
	})),
	{ category: "groceries", occurredAt: local(tuesday(3), "18:05") },
	// Same day as `at`, after it: must not count.
	{ category: "fast_food", occurredAt: local(tuesday(0), "17:24") },
];

test("counts the long-Tuesday evidence as of `at`", () => {
	assert.deepEqual(similarDays({ transactions, events, at }), {
		matched: 4,
		of: 5,
		outcome: "fast_food",
		label: "4 of your last 5 long Tuesdays",
		longDay: true,
	});
});

test("purchases without a time never support a time window", () => {
	const dateOnly = transactions.map((t) => ({ ...t, dateOnly: true }));
	const got = similarDays({ transactions: dateOnly, events, at });
	assert.equal(got.outcome, null);
	assert.equal(got.matched, 0);
	assert.equal(got.label, null);
});

test("no history gives no days", () => {
	const got = similarDays({ transactions: [], events: [], at });
	assert.equal(got.of, 0);
	assert.equal(got.label, null);
});
