import assert from "node:assert/strict";
import { test } from "node:test";
import {
	defaultReviewDate,
	rangeError,
	reviewDateError,
	todayIn,
} from "../../src/lib/review/dates";

test("default date is yesterday in Budapest across midnight (CET)", () => {
	// 22:59 UTC on 3 Dec = 23:59 on 3 Dec in Budapest.
	assert.equal(
		defaultReviewDate(new Date("2026-12-03T22:59:00Z")),
		"2026-12-02",
	);
	// 23:00 UTC on 3 Dec = 00:00 on 4 Dec in Budapest.
	assert.equal(
		defaultReviewDate(new Date("2026-12-03T23:00:00Z")),
		"2026-12-03",
	);
});

test("default date across midnight in summer time (CEST)", () => {
	assert.equal(
		defaultReviewDate(new Date("2026-07-10T21:59:00Z")),
		"2026-07-09",
	);
	assert.equal(
		defaultReviewDate(new Date("2026-07-10T22:00:00Z")),
		"2026-07-10",
	);
});

test("default date across a month and year boundary", () => {
	assert.equal(
		defaultReviewDate(new Date("2026-12-31T23:30:00Z")),
		"2026-12-31",
	);
	assert.equal(todayIn(new Date("2026-12-31T23:30:00Z")), "2027-01-01");
	assert.equal(
		defaultReviewDate(new Date("2027-03-01T08:00:00Z")),
		"2027-02-28",
	);
});

test("future dates are rejected, today and the past are not", () => {
	const now = new Date("2026-12-03T23:30:00Z"); // 4 Dec in Budapest
	assert.equal(reviewDateError("2026-12-04", now), null);
	assert.equal(reviewDateError("2026-12-01", now), null);
	assert.match(reviewDateError("2026-12-05", now) ?? "", /future/);
});

test("range checks: order, future, at most 31 days", () => {
	const now = new Date("2026-12-04T10:00:00Z");
	assert.equal(rangeError("2026-11-04", "2026-12-04", now), null);
	assert.match(rangeError("2026-11-03", "2026-12-04", now) ?? "", /31/);
	assert.match(rangeError("2026-12-04", "2026-12-01", now) ?? "", /after/);
	assert.match(rangeError("2026-12-01", "2026-12-05", now) ?? "", /future/);
});
