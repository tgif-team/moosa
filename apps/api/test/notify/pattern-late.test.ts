import assert from "node:assert/strict";
import { test } from "node:test";
import { sendWindow } from "../../src/lib/notify/pattern-due";

const data = { transactions: [], events: [], workouts: [] };
const window = (typicalTime: string) =>
	sendWindow(
		{
			situation: {
				kind: "weekday",
				weekday: "sat",
				timeOfDay: null,
				label: "Saturdays",
			},
			typicalTime,
		},
		data,
		new Date("2026-12-12T12:00:00Z"),
	);
const at = (h: number, m: number) => h * 60 + m;

test("a habit after 22:00 is announced before the quiet hours", () => {
	assert.deepEqual(window("22:52"), [at(21, 30), at(21, 59)]);
});

test("a habit just after 08:00 keeps a window a tick can hit", () => {
	const [, end] = window("08:05") ?? [0, 0];
	assert.equal(end, at(8, 15));
});

test("a midday habit is announced in the half hour before it", () => {
	assert.deepEqual(window("12:44"), [at(12, 14), at(12, 44)]);
});
