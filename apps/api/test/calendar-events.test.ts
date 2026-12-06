import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CALENDAR_LIMITS, cutChars, deviceSyncSchema } from "@moosa/shared";
import {
	diffEventRows,
	type EventRow,
	fromDevice,
	isDeadlineTitle,
	toRows,
} from "../src/lib/calendar/events";
import { parseIcs } from "../src/lib/calendar/ics";
import { defaultLabel, isStale } from "../src/lib/calendar/store";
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

describe("source sync diff (#276)", () => {
	const row = (
		title: string,
		start: string,
		end: string,
		kind: EventRow["kind"] = "class",
	): EventRow => ({
		kind,
		title,
		startsAt: new Date(start),
		endsAt: new Date(end),
	});
	const lecture = row(
		"Előadás",
		"2026-12-07T08:00:00Z",
		"2026-12-07T09:30:00Z",
	);
	const birthday = row(
		"Anna birthday",
		"2026-12-09T23:00:00Z",
		"2026-12-10T23:00:00Z",
		"all_day",
	);
	const examDeadline = row(
		"Statisztika vizsga",
		"2026-12-08T09:00:00Z",
		"2026-12-08T09:00:00Z",
		"deadline",
	);
	const examBlock = row(
		"Statisztika vizsga",
		"2026-12-08T09:00:00Z",
		"2026-12-08T11:00:00Z",
	);
	const stored = [
		{ id: "a", ...lecture },
		{ id: "b", ...birthday },
		{ id: "c", ...examDeadline },
		{ id: "d", ...examBlock },
	];

	test("the same events in another order change nothing", () => {
		assert.deepEqual(
			diffEventRows(stored, [examBlock, birthday, examDeadline, lecture]),
			{ remove: [], insert: [] },
		);
	});

	test("equal times from separate Date objects count as the same event", () => {
		const copy = row(
			"Előadás",
			"2026-12-07T08:00:00.000Z",
			"2026-12-07T09:30:00.000Z",
		);
		assert.deepEqual(diffEventRows([{ id: "a", ...lecture }], [copy]), {
			remove: [],
			insert: [],
		});
	});

	test("a moved event is replaced, the rest keep their rows", () => {
		const moved = row(
			"Előadás",
			"2026-12-07T10:00:00Z",
			"2026-12-07T11:30:00Z",
		);
		assert.deepEqual(
			diffEventRows(stored, [moved, birthday, examDeadline, examBlock]),
			{ remove: ["a"], insert: [moved] },
		);
	});

	test("a renamed event is replaced", () => {
		const renamed = row(
			"Anna 21st",
			"2026-12-09T23:00:00Z",
			"2026-12-10T23:00:00Z",
			"all_day",
		);
		assert.deepEqual(
			diffEventRows(stored, [lecture, renamed, examDeadline, examBlock]),
			{ remove: ["b"], insert: [renamed] },
		);
	});

	test("an event that only ends later is replaced", () => {
		const longer = row(
			"Előadás",
			"2026-12-07T08:00:00Z",
			"2026-12-07T10:00:00Z",
		);
		assert.deepEqual(
			diffEventRows(stored, [longer, birthday, examDeadline, examBlock]),
			{ remove: ["a"], insert: [longer] },
		);
	});

	test("an emoji at the title limit is kept whole (#279)", () => {
		const at = ["2026-12-01T08:00:00Z", "2026-12-01T09:00:00Z"] as const;
		const sent = ev(`${"a".repeat(199)}😀tail`, ...at);
		const want = `${"a".repeat(199)}😀`;
		assert.equal(
			deviceSyncSchema.parse({ events: [sent] }).events[0]?.title,
			want,
		);
		assert.equal(fromDevice([sent], NOW)[0]?.title, want);
	});

	test("a link's own name is cut on whole characters (#279)", () => {
		assert.equal(
			defaultLabel("https://example.com/c.ics", `${"a".repeat(59)}📅 more`),
			`${"a".repeat(59)}📅`,
		);
	});

	test("a long title cut in the middle of an emoji keeps its row", () => {
		// A phone (or a row stored before #279) can hold half an emoji;
		// Postgres stores that half as U+FFFD.
		const sent = `${"a".repeat(199)}😀`.slice(0, 200);
		const kept = `${"a".repeat(199)}�`;
		const at = ["2026-12-07T08:00:00Z", "2026-12-07T09:00:00Z"] as const;
		assert.deepEqual(
			diffEventRows([{ id: "e", ...row(kept, ...at) }], [row(sent, ...at)]),
			{ remove: [], insert: [] },
		);
	});

	test("the kind is part of what must match", () => {
		const asClass = { ...examDeadline, kind: "class" as const };
		assert.deepEqual(diffEventRows([{ id: "c", ...examDeadline }], [asClass]), {
			remove: ["c"],
			insert: [asClass],
		});
	});

	test("a deleted event is removed, a new one inserted", () => {
		const added = row(
			"Fogorvos",
			"2026-12-11T13:00:00Z",
			"2026-12-11T13:30:00Z",
		);
		assert.deepEqual(
			diffEventRows(stored, [lecture, examDeadline, examBlock, added]),
			{ remove: ["b"], insert: [added] },
		);
	});

	test("identical events are counted, not merged", () => {
		const twice = [
			{ id: "x", ...lecture },
			{ id: "y", ...lecture },
		];
		assert.deepEqual(diffEventRows(twice, [lecture]), {
			remove: ["y"],
			insert: [],
		});
		assert.deepEqual(diffEventRows(twice, [lecture, lecture, lecture]), {
			remove: [],
			insert: [lecture],
		});
	});

	test("nothing stored (a demo reset deleted the rows) inserts everything", () => {
		assert.deepEqual(diffEventRows([], [lecture, birthday]), {
			remove: [],
			insert: [lecture, birthday],
		});
	});

	test("an empty calendar removes every stored row", () => {
		assert.deepEqual(diffEventRows(stored, []), {
			remove: ["a", "b", "c", "d"],
			insert: [],
		});
	});
});

describe("cutChars (#279)", () => {
	const a = (n: number) => "a".repeat(n);
	test("an emoji at the limit stays whole", () => {
		assert.equal(cutChars(`${a(199)}😀tail`, 200), `${a(199)}😀`);
	});
	test("an emoji past the limit is dropped whole, never halved", () => {
		assert.equal(cutChars(`${a(200)}😀`, 200), a(200));
	});
	test("counts characters, not UTF-16 units", () => {
		assert.equal(cutChars("😀".repeat(300), 200), "😀".repeat(200));
	});
	test("short titles are unchanged", () => {
		assert.equal(cutChars("Előadás", 200), "Előadás");
	});
	test("a flag at the cut keeps its first half, never U+FFFD (accepted)", () => {
		assert.equal(cutChars(`${a(199)}🇭🇺`, 200), `${a(199)}🇭`);
	});
});
