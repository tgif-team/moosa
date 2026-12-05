import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReviewTodayResponse, TodayResponse } from "@moosa/shared";
import { dayFrom } from "../lib/today-day.ts";

const dates = [
	"2026-11-29",
	"2026-11-30",
	"2026-12-01",
	"2026-12-02",
	"2026-12-03",
	"2026-12-04",
	"2026-12-05",
];

const data = {
	date: "2026-12-05",
	range: [],
	days: dates.map((date) => ({ date })),
} as unknown as ReviewTodayResponse;

test("dayFrom returns the matching day", () => {
	assert.equal(dayFrom(data, "2026-12-03"), data.days[4]);
	assert.equal(dayFrom(data, "2026-11-29")?.date, "2026-11-29");
});

test("dayFrom returns undefined for a date outside the seven days", () => {
	assert.equal(dayFrom(data, "2026-11-28"), undefined);
	assert.equal(dayFrom(data, "2026-12-06"), undefined);
});

test("dayFrom returns undefined without data", () => {
	assert.equal(dayFrom(undefined, "2026-12-03"), undefined);
});

test("dayFrom returns the day typed as TodayResponse", () => {
	const day: TodayResponse | undefined = dayFrom(data, "2026-12-05");
	assert.equal(day?.date, "2026-12-05");
});
