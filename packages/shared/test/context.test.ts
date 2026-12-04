import assert from "node:assert/strict";
import { test } from "node:test";
import { contextSnapshotSchema } from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

const valid = {
	transactionId: "00000000-0000-0000-0000-000000000001",
	hoursBooked: 6.5,
	lastEventEnd: "2026-12-01T16:30:00Z",
	workoutToday: true,
	hoursSinceLastFoodPurchase: 8.5,
	deadlineWithin48h: false,
	timeOfDay: "evening",
	weekday: "tue",
	locationType: "campus",
};

test("contextSnapshotSchema accepts a full snapshot", () => {
	assert.equal(ok(contextSnapshotSchema, valid), true);
});

test("contextSnapshotSchema allows null lastEventEnd and hoursSinceLastFoodPurchase", () => {
	assert.equal(
		ok(contextSnapshotSchema, {
			...valid,
			lastEventEnd: null,
			hoursSinceLastFoodPurchase: null,
		}),
		true,
	);
});

test("contextSnapshotSchema rejects negative hoursBooked", () => {
	assert.equal(ok(contextSnapshotSchema, { ...valid, hoursBooked: -1 }), false);
});

test("contextSnapshotSchema rejects full weekday names", () => {
	assert.equal(
		ok(contextSnapshotSchema, { ...valid, weekday: "tuesday" }),
		false,
	);
});

test("contextSnapshotSchema rejects non-UTC lastEventEnd", () => {
	assert.equal(
		ok(contextSnapshotSchema, {
			...valid,
			lastEventEnd: "2026-12-01T17:30:00+01:00",
		}),
		false,
	);
});

test("contextSnapshotSchema requires deadlineWithin48h", () => {
	const { deadlineWithin48h: _omitted, ...withoutDeadline } = valid;
	assert.equal(ok(contextSnapshotSchema, withoutDeadline), false);
});
