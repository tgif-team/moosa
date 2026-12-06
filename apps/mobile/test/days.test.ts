import assert from "node:assert/strict";
import { test } from "node:test";
import type { Day, DayComparison, DayPurchase, Pattern } from "@moosa/shared";
import {
	comparisonBasis,
	comparisonSides,
	dayLine,
	daysEmptyCopy,
	dayTitle,
	defaultDay,
	HOUR_PX,
	hoursWords,
	MIN_EVENT_PX,
	PURCHASE_ROW_PX,
	placeEvents,
	placePurchases,
	stripBars,
	timelineHeight,
	timeRange,
	usesWords,
	weekdayInitial,
} from "../lib/days";

const HUF = (amount: string) => ({ amount, currency: "HUF" });

let n = 0;
const buy = (minutes: number | null, amount = "1000"): DayPurchase => ({
	transaction: {
		id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
		money: HUF(amount),
		merchantRaw: "SHOP",
		merchantName: "Wolt",
		category: "delivery",
		occurredAt: "2026-12-01T20:00:00.000Z",
		source: "bank",
	},
	minutes,
});

const day = (over: Partial<Day> = {}): Day => ({
	date: "2026-12-01",
	events: [],
	workouts: [],
	purchases: [],
	spent: HUF("0"),
	bookedHours: 0,
	lastEnd: null,
	heaviness: null,
	patternIds: [],
	comparisonIds: [],
	...over,
});

const ev = (id: string, startMin: number, endMin: number) => ({
	id,
	title: id,
	kind: "class" as const,
	due: false,
	startMin,
	endMin,
});

test("the screen opens on the latest day with anything in it", () => {
	const empty = day({ date: "2026-12-06" });
	const full = day({ date: "2026-12-05", purchases: [buy(600)] });
	assert.equal(defaultDay([empty, full]), "2026-12-05");
	assert.equal(defaultDay([empty]), "2026-12-06");
	assert.equal(defaultDay([]), null);
});

test("the timeline shows 8 to 20 at least, widened to whole hours", () => {
	assert.deepEqual(timeRange(day()), { startMin: 480, endMin: 1200 });
	const wide = day({
		events: [ev("a", 7 * 60 + 15, 9 * 60)],
		purchases: [buy(22 * 60 + 40)],
	});
	assert.deepEqual(timeRange(wide), { startMin: 420, endMin: 1380 });
	// Past midnight is clipped to the day.
	assert.equal(timeRange(day({ events: [ev("b", 1380, 1500)] })).endMin, 1440);
});

test("overlapping events share lanes, the rest take the full width", () => {
	const d = day({
		events: [ev("a", 600, 720), ev("b", 660, 780), ev("c", 900, 960)],
	});
	const placed = placeEvents(d, timeRange(d));
	const by = (id: string) => placed.find((p) => p.event.id === id);
	assert.deepEqual([by("a")?.lane, by("a")?.lanes], [0, 2]);
	assert.deepEqual([by("b")?.lane, by("b")?.lanes], [1, 2]);
	assert.deepEqual([by("c")?.lane, by("c")?.lanes], [0, 1]);
	assert.equal(by("a")?.top, ((600 - 480) / 60) * HOUR_PX);
	// A ten-minute event still holds its title.
	const short = day({ events: [ev("s", 600, 610)] });
	assert.equal(placeEvents(short, timeRange(short))[0]?.height, MIN_EVENT_PX);
});

test("purchase labels never overlap and never sit above their dot", () => {
	const d = day({ purchases: [buy(1200), buy(1201), buy(1202), buy(null)] });
	const range = timeRange(d);
	const placed = placePurchases(d, range);
	assert.equal(placed.length, 3, "a date-only purchase is not on the grid");
	for (let i = 1; i < placed.length; i++)
		assert.ok(
			(placed[i]?.labelTop ?? 0) - (placed[i - 1]?.labelTop ?? 0) >=
				PURCHASE_ROW_PX,
		);
	assert.ok(
		timelineHeight(range, placed) >=
			(placed[2]?.labelTop ?? 0) + PURCHASE_ROW_PX,
	);
});

test("strip bars: hours over at least 8, money over the biggest day", () => {
	const bars = stripBars([
		day({ bookedHours: 4, spent: HUF("2000") }),
		day({ date: "2026-11-30", bookedHours: 10, spent: HUF("8000") }),
	]);
	assert.deepEqual(
		bars.map((b) => [b.hours, b.spent]),
		[
			[0.4, 0.25],
			[1, 1],
		],
	);
	assert.deepEqual(
		stripBars([day()]).map((b) => [b.hours, b.spent]),
		[[0, 0]],
	);
});

test("day words", () => {
	assert.equal(weekdayInitial("2026-12-01"), "T");
	assert.equal(dayTitle("2026-12-06", "2026-12-06"), "Today");
	assert.equal(dayTitle("2026-12-05", "2026-12-06"), "Yesterday");
	assert.equal(dayTitle("2026-12-01", "2026-12-06"), "Tue 1 Dec");
	assert.equal(dayTitle("2026-11-30", "2026-12-01"), "Yesterday");
	assert.equal(hoursWords(0), "0 h");
	assert.equal(hoursWords(0.4), "½ h");
	assert.equal(hoursWords(2.6), "2½ h");
	assert.equal(hoursWords(8), "8 h");
});

test("the day's line says only what is true of it", () => {
	assert.equal(dayLine(day()), "Nothing booked.");
	assert.equal(
		dayLine(
			day({
				lastEnd: "19:30",
				events: [{ ...ev("x", 600, 1170), due: true }],
				workouts: [{ startMin: null, endMin: null }],
				heaviness: 0.7,
			}),
		),
		"Booked until 19:30, a deadline due, you trained and heavier than your usual.",
	);
	assert.equal(
		dayLine(day({ lastEnd: "16:00", heaviness: 0.2 })),
		"Booked until 16:00.",
	);
	// An all-day deadline books no hours: it is still "nothing booked".
	const due = { ...ev("d", 1439, 1439), kind: "deadline" as const, due: true };
	assert.equal(
		dayLine(day({ events: [due] })),
		"Nothing booked and a deadline due.",
	);
});

test("a pattern says what it was found with", () => {
	assert.equal(
		usesWords({ uses: ["calendar"] } as Pick<Pattern, "uses">),
		"Found with your calendar and your purchases",
	);
	assert.equal(
		usesWords({ uses: ["workouts"] } as Pick<Pattern, "uses">),
		"Found with your training days and your purchases",
	);
	assert.equal(usesWords({ uses: [] }), "Found in your purchases");
});

test("a comparison's sides: the higher one first", () => {
	const c: DayComparison = {
		id: "busy_free:all",
		group: "all",
		sentence: "…",
		busy: { days: 17, perDay: HUF("8282"), dates: [] },
		free: { days: 11, perDay: HUF("12827"), dates: [] },
		ratio: 1.5,
		higher: "free",
	};
	assert.deepEqual(
		comparisonSides(c).map((s) => s.label),
		["Free day", "Busy day"],
	);
	assert.equal(
		comparisonBasis(c),
		"Based on 17 busy days and 11 free days in the last 6 weeks.",
	);
});

test("empty copy: learning, no calendar, nothing yet, or none", () => {
	const base = { calendar: true, learning: false, patterns: 0, comparisons: 0 };
	assert.match(daysEmptyCopy({ ...base, learning: true }) ?? "", /three weeks/);
	assert.match(
		daysEmptyCopy({ ...base, calendar: false }) ?? "",
		/calendar connected/,
	);
	assert.match(daysEmptyCopy(base) ?? "", /Nothing stands out yet/);
	assert.equal(daysEmptyCopy({ ...base, patterns: 1 }), null);
});
