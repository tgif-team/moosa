import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	parseDuration,
	parseIcs,
	parseRule,
	resolveZone,
	unescapeText,
	unfold,
} from "../src/lib/calendar/ics";
import { wallToMs } from "../src/lib/calendar/time";

const NOW = new Date("2026-12-05T12:00:00Z");
const opts = (over: Partial<Parameters<typeof parseIcs>[1]> = {}) => ({
	now: NOW,
	daysBack: 120,
	daysAhead: 60,
	maxEvents: 2000,
	maxTitleLength: 200,
	...over,
});

const cal = (...events: string[]) =>
	[
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//test//EN",
		...events.flatMap((e) => [
			"BEGIN:VEVENT",
			...e.trim().split("\n"),
			"END:VEVENT",
		]),
		"END:VCALENDAR",
	].join("\r\n");

const iso = (d: Date | undefined) => d?.toISOString();
const parse = (text: string, o = opts()) => parseIcs(text, o).events;

describe("ics basics", () => {
	test("unfolds continuation lines (space and tab)", () => {
		assert.deepEqual(unfold("A:one\r\n two\r\n\tthree\r\nB:x"), [
			"A:onetwothree",
			"B:x",
		]);
	});

	test("unescapes SUMMARY text; line breaks become spaces", () => {
		assert.equal(
			unescapeText("Lunch\\, with \\;friends\\nand \\\\ more"),
			"Lunch, with ;friends and \\ more",
		);
	});

	test("folded SUMMARY with escapes is read whole", () => {
		const [e] = parse(
			cal(
				"UID:1\nSUMMARY:Statisztika el\n őadás\\, B épület\nDTSTART:20261201T080000Z\nDTEND:20261201T093000Z",
			),
		);
		assert.equal(e?.title, "Statisztika előadás, B épület");
	});

	test("UTC times", () => {
		const [e] = parse(
			cal("SUMMARY:x\nDTSTART:20261201T080000Z\nDTEND:20261201T093000Z"),
		);
		assert.equal(iso(e.start), "2026-12-01T08:00:00.000Z");
		assert.equal(iso(e.end), "2026-12-01T09:30:00.000Z");
		assert.equal(e.allDay, false);
	});

	test("TZID=Europe/Budapest in summer (+2) and winter (+1)", () => {
		const evs = parse(
			cal(
				"SUMMARY:summer\nDTSTART;TZID=Europe/Budapest:20261001T100000\nDTEND;TZID=Europe/Budapest:20261001T110000",
				"SUMMARY:winter\nDTSTART;TZID=Europe/Budapest:20261102T100000\nDTEND;TZID=Europe/Budapest:20261102T110000",
			),
		);
		assert.deepEqual(
			evs.map((e) => [e.title, iso(e.start)]),
			[
				["summer", "2026-10-01T08:00:00.000Z"],
				["winter", "2026-11-02T09:00:00.000Z"],
			],
		);
	});

	test("other IANA zones, Windows names and prefixed TZIDs", () => {
		const evs = parse(
			cal(
				"SUMMARY:ny\nDTSTART;TZID=America/New_York:20261201T090000\nDTEND;TZID=America/New_York:20261201T100000",
				'SUMMARY:win\nDTSTART;TZID="Central Europe Standard Time":20261201T090000\nDTEND;TZID="Central Europe Standard Time":20261201T100000',
				"SUMMARY:moz\nDTSTART;TZID=/mozilla.org/20050126_1/Europe/London:20261201T090000\nDTEND;TZID=/mozilla.org/20050126_1/Europe/London:20261201T100000",
			),
		);
		const byTitle = Object.fromEntries(evs.map((e) => [e.title, iso(e.start)]));
		assert.equal(byTitle.ny, "2026-12-01T14:00:00.000Z");
		assert.equal(byTitle.win, "2026-12-01T08:00:00.000Z");
		assert.equal(byTitle.moz, "2026-12-01T09:00:00.000Z");
		assert.equal(resolveZone("Nowhere/Unknown_Zone"), "Europe/Budapest");
	});

	test("floating times are read as Europe/Budapest", () => {
		const [e] = parse(
			cal("SUMMARY:x\nDTSTART:20261201T100000\nDTEND:20261201T110000"),
		);
		assert.equal(iso(e.start), "2026-12-01T09:00:00.000Z");
	});

	test("all-day (VALUE=DATE) runs local midnight to midnight; multi-day too", () => {
		const evs = parse(
			cal(
				"SUMMARY:Anna szülinap\nDTSTART;VALUE=DATE:20261210\nDTEND;VALUE=DATE:20261211",
				"SUMMARY:Ski trip\nDTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261223",
				"SUMMARY:no end\nDTSTART;VALUE=DATE:20261212",
			),
		);
		const [bday, noEnd, trip] = evs;
		assert.equal(bday.allDay, true);
		assert.equal(iso(bday.start), "2026-12-09T23:00:00.000Z");
		assert.equal(iso(bday.end), "2026-12-10T23:00:00.000Z");
		assert.equal(iso(noEnd.end), "2026-12-12T23:00:00.000Z");
		assert.equal(iso(trip.start), "2026-12-19T23:00:00.000Z");
		assert.equal(iso(trip.end), "2026-12-22T23:00:00.000Z");
	});

	test("DURATION when DTEND is missing", () => {
		assert.deepEqual(parseDuration("PT1H30M"), { days: 0, ms: 5_400_000 });
		assert.deepEqual(parseDuration("P1W"), { days: 7, ms: 0 });
		assert.equal(parseDuration("P"), null);
		const [e] = parse(
			cal("SUMMARY:x\nDTSTART:20261201T080000Z\nDURATION:PT1H30M"),
		);
		assert.equal(iso(e.end), "2026-12-01T09:30:00.000Z");
	});

	test("STATUS:CANCELLED is skipped; VALARM inside an event is ignored", () => {
		const evs = parse(
			cal(
				"SUMMARY:gone\nSTATUS:CANCELLED\nDTSTART:20261201T080000Z\nDTEND:20261201T090000Z",
				"SUMMARY:kept\nDTSTART:20261201T080000Z\nDTEND:20261201T090000Z\nBEGIN:VALARM\nACTION:DISPLAY\nDESCRIPTION:Reminder\nTRIGGER:-PT15M\nEND:VALARM",
			),
		);
		assert.deepEqual(
			evs.map((e) => e.title),
			["kept"],
		);
	});

	test("events outside the window are dropped; end before start too", () => {
		const evs = parse(
			cal(
				"SUMMARY:old\nDTSTART:20260101T080000Z\nDTEND:20260101T090000Z",
				"SUMMARY:far\nDTSTART:20270601T080000Z\nDTEND:20270601T090000Z",
				"SUMMARY:backwards\nDTSTART:20261201T100000Z\nDTEND:20261201T090000Z",
				"SUMMARY:in\nDTSTART:20261201T080000Z\nDTEND:20261201T090000Z",
			),
		);
		assert.deepEqual(
			evs.map((e) => e.title),
			["in"],
		);
	});

	test("long titles are cut on whole characters (#279)", () => {
		const [e] = parse(
			cal(
				`SUMMARY:${"a".repeat(199)}😀${"b".repeat(10)}\nDTSTART:20261201T080000Z\nDTEND:20261201T090000Z`,
			),
		);
		assert.equal(e.title, `${"a".repeat(199)}😀`);
	});

	test("long titles are cut", () => {
		const [e] = parse(
			cal(
				`SUMMARY:${"a".repeat(500)}\nDTSTART:20261201T080000Z\nDTEND:20261201T090000Z`,
			),
		);
		assert.equal(e.title.length, 200);
	});
});

describe("ics recurrence", () => {
	test("WEEKLY BYDAY across the October DST change keeps 10:00 local", () => {
		const evs = parse(
			cal(
				"UID:w\nSUMMARY:Makro\nDTSTART;TZID=Europe/Budapest:20261019T100000\nDTEND;TZID=Europe/Budapest:20261019T113000\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4",
			),
		);
		assert.deepEqual(
			evs.map((e) => iso(e.start)),
			[
				"2026-10-19T08:00:00.000Z",
				"2026-10-21T08:00:00.000Z",
				"2026-10-26T09:00:00.000Z",
				"2026-10-28T09:00:00.000Z",
			],
		);
		assert.ok(
			evs.every((e) => e.end.getTime() - e.start.getTime() === 5_400_000),
		);
	});

	test("DAILY with INTERVAL and UNTIL", () => {
		const evs = parse(
			cal(
				"SUMMARY:d\nDTSTART:20261201T070000Z\nDTEND:20261201T080000Z\nRRULE:FREQ=DAILY;INTERVAL=2;UNTIL=20261207T070000Z",
			),
		);
		assert.deepEqual(
			evs.map((e) => iso(e.start).slice(0, 10)),
			["2026-12-01", "2026-12-03", "2026-12-05", "2026-12-07"],
		);
	});

	test("EXDATE removes an occurrence; RECURRENCE-ID moves one", () => {
		const evs = parse(
			cal(
				"UID:abc\nSUMMARY:Seminar\nDTSTART;TZID=Europe/Budapest:20261130T120000\nDTEND;TZID=Europe/Budapest:20261130T133000\nRRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=Europe/Budapest:20261207T120000",
				"UID:abc\nRECURRENCE-ID;TZID=Europe/Budapest:20261214T120000\nSUMMARY:Seminar (moved)\nDTSTART;TZID=Europe/Budapest:20261215T160000\nDTEND;TZID=Europe/Budapest:20261215T173000",
			),
		);
		assert.deepEqual(
			evs.map((e) => [e.title, iso(e.start)]),
			[
				["Seminar", "2026-11-30T11:00:00.000Z"],
				["Seminar (moved)", "2026-12-15T15:00:00.000Z"],
				["Seminar", "2026-12-21T11:00:00.000Z"],
			],
		);
	});

	test("a cancelled RECURRENCE-ID drops that occurrence", () => {
		const evs = parse(
			cal(
				"UID:c\nSUMMARY:Gym\nDTSTART:20261201T160000Z\nDTEND:20261201T170000Z\nRRULE:FREQ=DAILY;COUNT=3",
				"UID:c\nRECURRENCE-ID:20261202T160000Z\nSTATUS:CANCELLED\nSUMMARY:Gym\nDTSTART:20261202T160000Z\nDTEND:20261202T170000Z",
			),
		);
		assert.deepEqual(
			evs.map((e) => iso(e.start).slice(0, 10)),
			["2026-12-01", "2026-12-03"],
		);
	});

	test("MONTHLY: last Friday, and the 31st skips short months", () => {
		const lastFri = parse(
			cal(
				"SUMMARY:lf\nDTSTART:20260925T170000Z\nDTEND:20260925T180000Z\nRRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=4",
			),
		);
		assert.deepEqual(
			lastFri.map((e) => iso(e.start).slice(0, 10)),
			["2026-09-25", "2026-10-30", "2026-11-27", "2026-12-25"],
		);
		const d31 = parse(
			cal(
				"SUMMARY:rent\nDTSTART;VALUE=DATE:20260831\nRRULE:FREQ=MONTHLY;COUNT=4",
			),
			opts({ daysAhead: 120 }),
		);
		assert.deepEqual(
			d31.map((e) => iso(e.start).slice(0, 10)),
			// Local midnights in UTC; Sep and Nov have no 31st.
			["2026-08-30", "2026-10-30", "2026-12-30", "2027-01-30"],
		);
	});

	test("YEARLY all-day birthday from years ago lands in the window", () => {
		const evs = parse(
			cal(
				"SUMMARY:Mom's birthday\nDTSTART;VALUE=DATE:19991210\nDTEND;VALUE=DATE:19991211\nRRULE:FREQ=YEARLY",
			),
		);
		assert.equal(evs.length, 1);
		assert.equal(iso(evs[0].start), "2026-12-09T23:00:00.000Z");
	});

	test("an endless rule is expanded only within the window", () => {
		const evs = parse(
			cal(
				"SUMMARY:daily\nDTSTART:20200101T060000Z\nDTEND:20200101T063000Z\nRRULE:FREQ=DAILY",
			),
		);
		assert.equal(evs.length, 180);
		assert.equal(iso(evs[0].start), "2026-08-08T06:00:00.000Z");
	});

	test("cap keeps the events nearest to now", () => {
		const r = parseIcs(
			cal(
				"SUMMARY:daily\nDTSTART:20200101T060000Z\nDTEND:20200101T063000Z\nRRULE:FREQ=DAILY",
			),
			opts({ maxEvents: 10 }),
		);
		assert.equal(r.truncated, true);
		assert.equal(r.events.length, 10);
		assert.equal(iso(r.events[0].start), "2026-12-01T06:00:00.000Z");
		assert.equal(iso(r.events[9].start), "2026-12-10T06:00:00.000Z");
	});

	test("unsupported rules keep only the first occurrence and are counted", () => {
		assert.equal(parseRule("FREQ=HOURLY"), null);
		assert.equal(parseRule("FREQ=MONTHLY;BYSETPOS=1;BYDAY=MO"), null);
		const r = parseIcs(
			cal(
				"SUMMARY:x\nDTSTART:20261201T060000Z\nDTEND:20261201T063000Z\nRRULE:FREQ=MINUTELY;COUNT=5",
			),
			opts(),
		);
		assert.equal(r.events.length, 1);
		assert.equal(r.unsupportedRules, 1);
	});

	test("spring DST: 02:30 (does not exist) lands after the jump; others keep local time", () => {
		const now = new Date("2027-03-20T12:00:00Z");
		const evs = parse(
			cal(
				"SUMMARY:night\nDTSTART;TZID=Europe/Budapest:20270327T023000\nDTEND;TZID=Europe/Budapest:20270327T033000\nRRULE:FREQ=DAILY;COUNT=3",
			),
			opts({ now }),
		);
		assert.deepEqual(
			evs.map((e) => iso(e.start)),
			[
				"2027-03-27T01:30:00.000Z", // CET 02:30
				"2027-03-28T01:30:00.000Z", // gap: 03:30 CEST
				"2027-03-29T00:30:00.000Z", // CEST 02:30
			],
		);
		assert.equal(
			wallToMs(
				{ y: 2026, m: 10, d: 25, h: 2, mi: 30, s: 0 },
				"Europe/Budapest",
			),
			Date.parse("2026-10-25T00:30:00Z"),
			"ambiguous autumn hour takes the first (summer-time) reading",
		);
	});
});

describe("real-world exports", () => {
	test("Google Calendar style (VTIMEZONE, X-WR-CALNAME, folded, recurring + exception)", () => {
		const text = [
			"BEGIN:VCALENDAR",
			"PRODID:-//Google Inc//Google Calendar 70.9054//EN",
			"VERSION:2.0",
			"CALSCALE:GREGORIAN",
			"METHOD:PUBLISH",
			"X-WR-CALNAME:Peti egyetem",
			"X-WR-TIMEZONE:Europe/Budapest",
			"BEGIN:VTIMEZONE",
			"TZID:Europe/Budapest",
			"X-LIC-LOCATION:Europe/Budapest",
			"BEGIN:DAYLIGHT",
			"TZOFFSETFROM:+0100",
			"TZOFFSETTO:+0200",
			"TZNAME:CEST",
			"DTSTART:19700329T020000",
			"RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
			"END:DAYLIGHT",
			"BEGIN:STANDARD",
			"TZOFFSETFROM:+0200",
			"TZOFFSETTO:+0100",
			"TZNAME:CET",
			"DTSTART:19701025T030000",
			"RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
			"END:STANDARD",
			"END:VTIMEZONE",
			"BEGIN:VEVENT",
			"DTSTART;TZID=Europe/Budapest:20260907T094500",
			"DTEND;TZID=Europe/Budapest:20260907T111500",
			"RRULE:FREQ=WEEKLY;WKST=MO;UNTIL=20261214T225959Z;BYDAY=MO,TH",
			"EXDATE;TZID=Europe/Budapest:20261102T094500",
			"DTSTAMP:20261204T200000Z",
			"UID:5c0ffee@google.com",
			"CREATED:20260901T100000Z",
			"DESCRIPTION:",
			"LAST-MODIFIED:20260901T100000Z",
			"LOCATION:Fővám tér 8\\, Budapest",
			"SEQUENCE:0",
			"STATUS:CONFIRMED",
			"SUMMARY:Pénzügyek alapjai előadás – nagyon hosszú cím ami több sorba ",
			" van tördelve",
			"TRANSP:OPAQUE",
			"BEGIN:VALARM",
			"ACTION:DISPLAY",
			"DESCRIPTION:This is an event reminder",
			"TRIGGER:-P0DT0H10M0S",
			"END:VALARM",
			"END:VEVENT",
			"END:VCALENDAR",
			"",
		].join("\r\n");
		const r = parseIcs(text, opts());
		assert.equal(r.calendarName, "Peti egyetem");
		assert.ok(r.events.every((e) => e.title.endsWith("sorba van tördelve")));
		const starts = r.events.map((e) => iso(e.start));
		// Window starts 2026-08-07; the course runs 7 Sep – 14 Dec, Mon+Thu, minus 2 Nov.
		assert.equal(starts[0], "2026-09-07T07:45:00.000Z");
		assert.ok(!starts.includes("2026-11-02T08:45:00.000Z"));
		assert.ok(starts.includes("2026-11-05T08:45:00.000Z"));
		assert.equal(starts.at(-1), "2026-12-14T08:45:00.000Z");
		assert.equal(r.events.length, 28); // 15 Mondays + 14 Thursdays − 1
	});

	test("Moodle style export (UTC deadlines with DTSTART = DTEND)", () => {
		const text = [
			"BEGIN:VCALENDAR",
			"METHOD:PUBLISH",
			"PRODID:-//Moodle Pty Ltd//NONSGML Moodle Version 2024100700//EN",
			"VERSION:2.0",
			"BEGIN:VEVENT",
			"UID:1234@moodle.uni-corvinus.hu",
			"SUMMARY:Esettanulmány beadandó határidő",
			"DESCRIPTION:Töltsd fel a PDF-et.",
			"CLASS:PUBLIC",
			"LAST-MODIFIED:20261120T101010Z",
			"DTSTAMP:20261204T090000Z",
			"DTSTART:20261207T225900Z",
			"DTEND:20261207T225900Z",
			"CATEGORIES:Vállalati pénzügyek",
			"END:VEVENT",
			"BEGIN:VEVENT",
			"UID:1235@moodle.uni-corvinus.hu",
			"SUMMARY:Quiz 3 opens",
			"DTSTAMP:20261204T090000Z",
			"DTSTART:20261209T080000Z",
			"DTEND:20261209T080000Z",
			"END:VEVENT",
			"END:VCALENDAR",
		].join("\n");
		const evs = parse(text);
		assert.deepEqual(
			evs.map((e) => [e.title, iso(e.start), iso(e.end)]),
			[
				[
					"Esettanulmány beadandó határidő",
					"2026-12-07T22:59:00.000Z",
					"2026-12-07T22:59:00.000Z",
				],
				[
					"Quiz 3 opens",
					"2026-12-09T08:00:00.000Z",
					"2026-12-09T08:00:00.000Z",
				],
			],
		);
	});
});
