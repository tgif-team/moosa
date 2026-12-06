import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceSyncSchema } from "@moosa/shared";
import {
	checkCalendarLink,
	connectedLine,
	MAX_EVENTS,
	sourceLine,
	syncWindow,
	toDeviceEvents,
} from "../lib/onboarding/calendar.ts";
import { goalsLeftToSave } from "../lib/onboarding/done.ts";

test("the sync window is the last 90 and next 30 days", () => {
	const now = new Date("2026-12-05T12:00:00.000Z");
	const { from, to } = syncWindow(now);
	assert.equal(from.toISOString(), "2026-09-06T12:00:00.000Z");
	assert.equal(to.toISOString(), "2027-01-04T12:00:00.000Z");
});

test("phone events map to title, start, end and all-day only", () => {
	const out = toDeviceEvents([
		{
			title: " Gym ",
			startDate: new Date("2026-12-02T17:00:00.000Z"),
			endDate: "2026-12-02T18:00:00.000Z",
			allDay: false,
			// @ts-expect-error extra fields from the phone are ignored
			notes: "private",
		},
		{ title: "", startDate: "2026-12-01", endDate: "2026-12-02", allDay: true },
		{ title: "broken", startDate: "nope", endDate: "2026-12-02" },
		{ title: "backwards", startDate: "2026-12-03", endDate: "2026-12-02" },
		{ title: null, startDate: null, endDate: null },
	]);
	assert.deepEqual(out, [
		{
			title: "Busy",
			start: "2026-12-01T00:00:00.000Z",
			end: "2026-12-02T00:00:00.000Z",
			allDay: true,
		},
		{
			title: "Gym",
			start: "2026-12-02T17:00:00.000Z",
			end: "2026-12-02T18:00:00.000Z",
			allDay: false,
		},
	]);
});

test("too many events keeps the most recent ones", () => {
	const many = Array.from({ length: MAX_EVENTS + 5 }, (_, i) => ({
		title: `e${i}`,
		startDate: new Date(Date.UTC(2026, 0, 1) + i * 60_000),
		endDate: new Date(Date.UTC(2026, 0, 1) + i * 60_000 + 1000),
	}));
	const out = toDeviceEvents(many);
	assert.equal(out.length, MAX_EVENTS);
	assert.equal(out.at(-1)?.title, `e${MAX_EVENTS + 4}`);
});

test("a full phone calendar still fits what the server accepts (#275)", () => {
	const many = Array.from({ length: 3500 }, (_, i) => ({
		title: `e${i}`,
		startDate: new Date(Date.UTC(2026, 0, 1) + i * 60_000),
		endDate: new Date(Date.UTC(2026, 0, 1) + i * 60_000 + 1000),
	}));
	const events = toDeviceEvents(many);
	assert.equal(deviceSyncSchema.safeParse({ events }).success, true);
});

test("calendar links: https only, webcal becomes https", () => {
	assert.deepEqual(checkCalendarLink(" webcal://example.com/a.ics "), {
		url: "https://example.com/a.ics",
	});
	assert.deepEqual(
		checkCalendarLink("https://calendar.google.com/x/basic.ics"),
		{
			url: "https://calendar.google.com/x/basic.ics",
		},
	);
	assert.ok("error" in checkCalendarLink(""));
	assert.ok("error" in checkCalendarLink("http://example.com/a.ics"));
	assert.ok("error" in checkCalendarLink("not a link"));
});

test("source line", () => {
	assert.equal(
		sourceLine({
			id: "1",
			kind: "link",
			label: "Work",
			eventsStored: 1,
			from: null,
			to: null,
		}),
		"Work, 1 event",
	);
});

test("a retry only saves the goals not yet saved", () => {
	assert.deepEqual(goalsLeftToSave(["a", "b", "c"], 0), ["a", "b", "c"]);
	assert.deepEqual(goalsLeftToSave(["a", "b", "c"], 2), ["c"]);
	assert.deepEqual(goalsLeftToSave(["a"], 3), []);
});

test("connected line: empty, one, many", () => {
	const src = {
		id: "1",
		kind: "device" as const,
		label: "Phone calendar",
		from: null,
		to: null,
	};
	assert.equal(
		connectedLine({ ...src, eventsStored: 0 }),
		"Connected. No events in the last 90 days yet.",
	);
	assert.equal(
		connectedLine({ ...src, eventsStored: 1 }),
		"Connected: Phone calendar, 1 event",
	);
	assert.equal(
		connectedLine({ ...src, eventsStored: 23 }),
		"Connected: Phone calendar, 23 events",
	);
});

test("a long phone title is cut on a whole character", () => {
	const [event] = toDeviceEvents([
		{
			title: `${"a".repeat(199)}😀tail`,
			startDate: "2026-12-02T17:00:00.000Z",
			endDate: "2026-12-02T18:00:00.000Z",
		},
	]);
	assert.equal(event?.title, `${"a".repeat(199)}😀`);
});
