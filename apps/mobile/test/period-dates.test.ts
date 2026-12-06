import assert from "node:assert/strict";
import { test } from "node:test";
import {
	canShift,
	customPeriod,
	dayTitle,
	monthGrid,
	periodDates,
	periodFromParams,
	periodOf,
	periodTitle,
	rangeShort,
	shiftPeriod,
} from "../lib/period-dates";

const TODAY = "2026-12-06"; // a Sunday

test("a week runs Monday to Sunday, a month from the 1st to its last day", () => {
	assert.deepEqual(periodOf("week", "2026-12-03"), {
		unit: "week",
		from: "2026-11-30",
		to: "2026-12-06",
	});
	assert.deepEqual(periodOf("month", "2026-11-17"), {
		unit: "month",
		from: "2026-11-01",
		to: "2026-11-30",
	});
	assert.equal(periodOf("month", "2028-02-10").to, "2028-02-29");
});

test("‹ › step by a day, a week, a month, or a custom range's length", () => {
	assert.equal(shiftPeriod(periodOf("day", TODAY), -1).from, "2026-12-05");
	assert.equal(shiftPeriod(periodOf("week", TODAY), -1).from, "2026-11-23");
	assert.equal(
		shiftPeriod(periodOf("month", "2026-01-15"), -1).from,
		"2025-12-01",
	);
	const custom = customPeriod("2026-11-01", "2026-11-10", TODAY);
	assert.deepEqual(shiftPeriod(custom, -1), {
		unit: "custom",
		from: "2026-10-22",
		to: "2026-10-31",
	});
});

test("you can't step into the future or past a year back", () => {
	assert.equal(canShift(periodOf("week", TODAY), 1, TODAY), false);
	assert.equal(canShift(periodOf("month", "2026-11-01"), 1, TODAY), true);
	assert.equal(canShift(periodOf("day", "2025-12-05"), -1, TODAY), false);
});

test("a custom range is put in order and cut to today", () => {
	assert.deepEqual(customPeriod("2026-12-20", "2026-11-28", TODAY), {
		unit: "custom",
		from: "2026-11-28",
		to: TODAY,
	});
});

test("periods are named the way people say them", () => {
	assert.equal(periodTitle(periodOf("day", TODAY), TODAY), "Today");
	assert.equal(periodTitle(periodOf("day", "2026-12-05"), TODAY), "Yesterday");
	assert.equal(periodTitle(periodOf("day", "2026-12-01"), TODAY), "Tue 1 Dec");
	assert.equal(periodTitle(periodOf("week", TODAY), TODAY), "This week");
	assert.equal(periodTitle(periodOf("week", "2026-11-25"), TODAY), "Last week");
	assert.equal(periodTitle(periodOf("week", "2026-11-12"), TODAY), "9–15 Nov");
	assert.equal(periodTitle(periodOf("month", "2026-11-01"), TODAY), "November");
	assert.equal(
		periodTitle(periodOf("month", "2025-12-01"), TODAY),
		"December 2025",
	);
	assert.equal(rangeShort("2026-10-28", "2026-11-03", TODAY), "28 Oct – 3 Nov");
	assert.equal(periodDates(periodOf("month", TODAY), TODAY), "1–6 Dec, so far");
	assert.equal(periodDates(periodOf("day", "2026-12-01"), TODAY), "Tuesday");
	assert.equal(dayTitle("2026-12-04", TODAY), "Fri 4 Dec");
});

test("the route's params come back as the same period, else this week", () => {
	assert.deepEqual(
		periodFromParams(
			{ unit: "month", from: "2026-11-01", to: "2026-11-30" },
			TODAY,
		),
		periodOf("month", "2026-11-01"),
	);
	assert.deepEqual(periodFromParams({}, TODAY), periodOf("week", TODAY));
	assert.deepEqual(
		periodFromParams({ unit: "day", from: "nonsense" }, TODAY),
		periodOf("day", TODAY),
	);
});

test("a month grid starts on Monday and fills whole weeks", () => {
	const grid = monthGrid("2026-12-01"); // 1 December 2026 is a Tuesday
	assert.equal(grid[0], null);
	assert.equal(grid[1], "2026-12-01");
	assert.equal(grid.length % 7, 0);
});
