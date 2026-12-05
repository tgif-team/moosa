import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CALENDAR_LIMITS, deviceSyncSchema } from "@moosa/shared";
import {
	fromDevice,
	isDeadlineTitle,
	toRows,
} from "../src/lib/calendar/events";
import { parseIcs } from "../src/lib/calendar/ics";
import { isStale } from "../src/lib/calendar/store";
import { buildContext } from "../src/lib/context";
import { detectExceptionDays } from "../src/lib/review/exceptions";
import {
	buildWindow,
	type RawWindow,
	scoreInputFor,
} from "../src/lib/review/load";
import { fingerprint } from "../src/lib/review/service";

const NOW = new Date("2026-12-05T12:00:00Z");
const ev = (title: string, start: string, end: string, allDay = false) => ({
	title,
	start,
	end,
	allDay,
});

describe("deadline titles", () => {
	test("Moodle, English and Hungarian deadline/exam words", () => {
		for (const t of [
			"Moodle: assignment due",
			"Assignment 2 is due",
			"Esettanulmány beadandó határidő",
			"Beadási határidő – Pénzügy",
			"Makro ZH",
			"Statisztika vizsga",
			"Final exam",
			"Project deadline",
			"Zárthelyi dolgozat",
		])
			assert.equal(isDeadlineTitle(t), true, t);
		for (const t of [
			"Makroökonómia előadás",
			"Lunch with Anna",
			"Example session",
			"Edzés",
		])
			assert.equal(isDeadlineTitle(t), false, t);
	});
});

describe("rows for calendar_events", () => {
	test("timed → class, all-day → all_day, deadline → deadline, exam → deadline + class", () => {
		const rows = toRows([
			{
				title: "Előadás",
				start: new Date("2026-12-07T08:00:00Z"),
				end: new Date("2026-12-07T09:30:00Z"),
				allDay: false,
			},
			{
				title: "Anna birthday",
				start: new Date("2026-12-09T23:00:00Z"),
				end: new Date("2026-12-10T23:00:00Z"),
				allDay: true,
			},
			{
				title: "Assignment 1 is due",
				start: new Date("2026-12-07T22:59:00Z"),
				end: new Date("2026-12-07T22:59:00Z"),
				allDay: false,
			},
			{
				title: "Statisztika vizsga",
				start: new Date("2026-12-08T09:00:00Z"),
				end: new Date("2026-12-08T11:00:00Z"),
				allDay: false,
			},
			{
				title: "Beadandó határidő",
				start: new Date("2026-12-10T23:00:00Z"),
				end: new Date("2026-12-11T23:00:00Z"),
				allDay: true,
			},
		]);
		assert.deepEqual(
			rows.map((r) => [
				r.kind,
				r.title,
				r.startsAt.toISOString(),
				r.endsAt.toISOString(),
			]),
			[
				[
					"class",
					"Előadás",
					"2026-12-07T08:00:00.000Z",
					"2026-12-07T09:30:00.000Z",
				],
				[
					"all_day",
					"Anna birthday",
					"2026-12-09T23:00:00.000Z",
					"2026-12-10T23:00:00.000Z",
				],
				[
					"deadline",
					"Assignment 1 is due",
					"2026-12-07T22:59:00.000Z",
					"2026-12-07T22:59:00.000Z",
				],
				[
					"deadline",
					"Statisztika vizsga",
					"2026-12-08T09:00:00.000Z",
					"2026-12-08T09:00:00.000Z",
				],
				[
					"class",
					"Statisztika vizsga",
					"2026-12-08T09:00:00.000Z",
					"2026-12-08T11:00:00.000Z",
				],
				// All-day deadline: 23:59 local on its day, like the seed.
				[
					"deadline",
					"Beadandó határidő",
					"2026-12-11T22:59:00.000Z",
					"2026-12-11T22:59:00.000Z",
				],
			],
		);
	});

	test("context: all-day events add no hours; deadlines within 48 h are seen", () => {
		const rows = toRows(
			fromDevice(
				[
					ev("Lecture", "2026-12-07T08:00:00Z", "2026-12-07T11:00:00Z"),
					ev("Seminar", "2026-12-07T13:00:00Z", "2026-12-07T16:30:00Z"),
					ev(
						"Anna birthday",
						"2026-12-06T23:00:00.000Z",
						"2026-12-07T23:00:00.000Z",
						true,
					),
					ev(
						"Assignment 1 is due",
						"2026-12-08T22:59:00Z",
						"2026-12-08T22:59:00Z",
					),
				],
				NOW,
			),
		);
		const c = buildContext({
			transaction: {
				id: "t",
				category: "fast_food",
				occurredAt: new Date("2026-12-07T17:00:00Z"),
				locationType: null,
			},
			events: rows,
			workouts: [],
			transactions: [],
		});
		assert.equal(c.hoursBooked, 6.5);
		assert.equal(c.lastEventEnd, "2026-12-07T16:30:00.000Z");
		assert.equal(c.deadlineWithin48h, true);
		assert.deepEqual(
			detectExceptionDays(rows, "Europe/Budapest").map((d) => [
				d.date,
				d.label,
			]),
			[["2026-12-07", "birthday"]],
		);
	});
});

describe("device sync mapping", () => {
	test("drops end < start and events outside 120 days back / 60 ahead", () => {
		const out = fromDevice(
			[
				ev("ok", "2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"),
				ev("backwards", "2026-12-01T10:00:00Z", "2026-12-01T09:00:00Z"),
				ev("too old", "2026-07-01T08:00:00Z", "2026-07-01T09:00:00Z"),
				ev("too far", "2027-03-01T08:00:00Z", "2027-03-01T09:00:00Z"),
				ev("offset", "2026-12-02T10:00:00+01:00", "2026-12-02T11:00:00+01:00"),
			],
			NOW,
		);
		assert.deepEqual(
			out.map((e) => [e.title, e.start.toISOString()]),
			[
				["ok", "2026-12-01T08:00:00.000Z"],
				["offset", "2026-12-02T09:00:00.000Z"],
			],
		);
	});

	test("all-day events snap to Budapest midnights (local-midnight and UTC-midnight phones)", () => {
		const out = fromDevice(
			[
				// iOS style: local midnight in UTC, end = last second of the day.
				ev("a", "2026-12-09T23:00:00.000Z", "2026-12-10T22:59:59.000Z", true),
				// UTC-midnight style, end = next midnight.
				ev("b", "2026-12-10T00:00:00.000Z", "2026-12-11T00:00:00.000Z", true),
				// Three-day trip.
				ev("c", "2026-12-19T23:00:00.000Z", "2026-12-22T23:00:00.000Z", true),
				// Zero-length all-day.
				ev("d", "2026-12-12T00:00:00.000Z", "2026-12-12T00:00:00.000Z", true),
			],
			NOW,
		);
		assert.deepEqual(
			out.map((e) => [e.title, e.start.toISOString(), e.end.toISOString()]),
			[
				["a", "2026-12-09T23:00:00.000Z", "2026-12-10T23:00:00.000Z"],
				["b", "2026-12-09T23:00:00.000Z", "2026-12-10T23:00:00.000Z"],
				["c", "2026-12-19T23:00:00.000Z", "2026-12-22T23:00:00.000Z"],
				["d", "2026-12-11T23:00:00.000Z", "2026-12-12T23:00:00.000Z"],
			],
		);
	});

	test("same input → same rows (idempotent mapping)", () => {
		const input = [
			ev("x", "2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"),
			ev("y", "2026-12-09T23:00:00.000Z", "2026-12-10T23:00:00.000Z", true),
		];
		assert.deepEqual(
			toRows(fromDevice(input, NOW)),
			toRows(fromDevice(input, NOW)),
		);
	});

	test("schema: titles over 200 chars are cut, not rejected; more than 2000 events rejected", () => {
		const long = deviceSyncSchema.parse({
			events: [
				ev("t".repeat(500), "2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"),
			],
		});
		assert.equal(long.events[0]?.title.length, 200);
		const many = Array.from({ length: CALENDAR_LIMITS.maxEvents + 1 }, () =>
			ev("x", "2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"),
		);
		const r = deviceSyncSchema.safeParse({ events: many });
		assert.equal(r.success, false);
		assert.equal(r.error?.issues[0]?.code, "too_big");
		assert.equal(
			deviceSyncSchema.safeParse({ events: [ev("x", "nope", "nope")] }).success,
			false,
		);
	});
});

describe("freshness", () => {
	const row = (over: Record<string, unknown> = {}) =>
		({
			id: "s",
			userId: "u",
			kind: "link",
			label: "x",
			url: "https://example.com/a.ics",
			etag: null,
			lastModified: null,
			syncedEvents: 10,
			lastSyncedAt: new Date(NOW.getTime() - 7 * 3_600_000),
			lastAttemptAt: new Date(NOW.getTime() - 7 * 3_600_000),
			createdAt: NOW,
			...over,
		}) as Parameters<typeof isStale>[0];
	test("older than 6 h, or rows went missing (demo reset), means stale", () => {
		assert.equal(isStale(row(), 10, NOW), true);
		const fresh = new Date(NOW.getTime() - 3_600_000);
		assert.equal(
			isStale(row({ lastSyncedAt: fresh, lastAttemptAt: fresh }), 10, NOW),
			false,
		);
		assert.equal(
			isStale(row({ lastSyncedAt: fresh, lastAttemptAt: fresh }), 0, NOW),
			true,
		);
		assert.equal(isStale(row({ kind: "device", url: null }), 0, NOW), false);
	});
	test("a failed attempt is not retried for 30 minutes", () => {
		const attempt = new Date(NOW.getTime() - 10 * 60_000);
		assert.equal(isStale(row({ lastAttemptAt: attempt }), 10, NOW), false);
		const older = new Date(NOW.getTime() - 40 * 60_000);
		assert.equal(isStale(row({ lastAttemptAt: older }), 10, NOW), true);
	});
});

describe("review cache fingerprint follows the calendar", () => {
	const base = (events: RawWindow["events"]): RawWindow => ({
		transactions: [
			{
				id: "00000000-0000-4000-8000-000000000001",
				amount: "2490",
				currency: "HUF",
				merchantRaw: "MCDONALDS",
				merchantName: "McDonald's",
				category: "fast_food",
				occurredAt: new Date("2026-12-07T18:00:00Z"),
				source: "seed",
				locationType: null,
			},
		],
		events,
		workouts: [],
		goals: [],
		reflections: [],
	});
	const fp = (events: RawWindow["events"]) =>
		fingerprint(
			scoreInputFor(
				buildWindow(base(events), "2026-12-07", "2026-12-07"),
				"2026-12-07",
			),
		);

	test("a synced long day or a birthday changes the fingerprint; same events do not", () => {
		const lecture = toRows(
			fromDevice(
				[ev("Lecture", "2026-12-07T08:00:00Z", "2026-12-07T10:00:00Z")],
				NOW,
			),
		);
		const longDay = toRows(
			fromDevice(
				[
					ev("Lecture", "2026-12-07T07:00:00Z", "2026-12-07T11:00:00Z"),
					ev("Lab", "2026-12-07T12:00:00Z", "2026-12-07T16:00:00Z"),
				],
				NOW,
			),
		);
		const bday = [
			...lecture,
			...toRows(
				fromDevice(
					[
						ev(
							"Anna birthday",
							"2026-12-06T23:00:00.000Z",
							"2026-12-07T23:00:00.000Z",
							true,
						),
					],
					NOW,
				),
			),
		];
		const a = fp(lecture);
		assert.equal(fp(lecture), a);
		assert.notEqual(fp(longDay), a);
		assert.notEqual(fp(bday), a);
	});
});

describe("a parsed link feeds the same mapping", () => {
	test("Moodle deadline from an .ics becomes a deadline row", () => {
		const r = parseIcs(
			"BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Assignment 1 is due\nDTSTART:20261207T225900Z\nDTEND:20261207T225900Z\nEND:VEVENT\nEND:VCALENDAR",
			{
				now: NOW,
				daysBack: 120,
				daysAhead: 60,
				maxEvents: 2000,
				maxTitleLength: 200,
			},
		);
		assert.deepEqual(
			toRows(r.events).map((x) => x.kind),
			["deadline"],
		);
	});
});
