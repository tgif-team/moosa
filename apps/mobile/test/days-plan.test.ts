import assert from "node:assert/strict";
import { test } from "node:test";
import type { Day, DayPlan, PlanItem } from "@moosa/shared";
import {
	clockOf,
	dayInSentence,
	dayName,
	defaultStart,
	eventDates,
	itemClock,
	itemOutcome,
	itemTime,
	planBars,
	planOutcome,
	planRow,
	restActual,
	roomLine,
	roomShare,
	START_TIMES,
	shiftDate,
	unitsShown,
	whenOf,
	wholeUnits,
} from "../lib/days-plan";

const huf = (n: number) => ({ amount: String(n), currency: "HUF" });
/** Money words with every kind of space read as one. */
const sp = (s: string | null) => s?.replace(/\s/gu, " ") ?? null;

const item = (over: Partial<PlanItem> = {}): PlanItem => ({
	id: "i1",
	eventId: null,
	title: "Dinner",
	startMin: 19 * 60,
	endMin: 21 * 60,
	source: "calendar",
	estimate: {
		usual: huf(8000),
		low: huf(6000),
		high: huf(9000),
		basis: 4,
		extra: null,
		line: "Usually 6–9 000 Ft",
	},
	expected: huf(8000),
	yours: false,
	goalIds: [],
	actual: null,
	...over,
});

const plan = (over: Partial<DayPlan> = {}): DayPlan => ({
	date: "2026-12-07",
	when: "ahead",
	set: false,
	items: [item()],
	rest: huf(2000),
	expected: huf(10000),
	room: { kind: "budget", amount: huf(12000) },
	goals: [],
	suggestion: null,
	intentions: [],
	spent: null,
	conclusion: null,
	told: [],
	...over,
});

test("shiftDate moves across months and years", () => {
	assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
	assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
});

test("dayName and dayInSentence name the near days", () => {
	const today = "2026-12-06";
	assert.equal(dayName(today, today), "Today");
	assert.equal(dayName("2026-12-07", today), "Tomorrow");
	assert.equal(dayName("2026-12-05", today), "Yesterday");
	assert.equal(dayName("2026-12-08", today), "Tue 8 Dec");
	assert.equal(dayInSentence("2026-12-07", today), "tomorrow");
	assert.equal(dayInSentence("2026-12-08", today), "Tue 8 Dec");
});

test("whenOf splits ahead, today and past", () => {
	assert.equal(whenOf("2026-12-07", "2026-12-06"), "ahead");
	assert.equal(whenOf("2026-12-06", "2026-12-06"), "today");
	assert.equal(whenOf("2026-12-01", "2026-12-06"), "past");
});

test("clockOf pads and wraps past midnight", () => {
	assert.equal(clockOf(7 * 60 + 5), "07:05");
	assert.equal(clockOf(1440 + 30), "00:30");
});

test("defaultStart is the next hour today and 9:00 on other days", () => {
	const now = new Date(2026, 11, 6, 14, 20);
	assert.equal(defaultStart("2026-12-06", "2026-12-06", now), 15 * 60);
	assert.equal(defaultStart("2026-12-07", "2026-12-06", now), 9 * 60);
	const late = new Date(2026, 11, 6, 23, 50);
	assert.equal(
		defaultStart("2026-12-06", "2026-12-06", late),
		START_TIMES[START_TIMES.length - 1],
	);
});

test("eventDates offers today, tomorrow, yesterday and the picked day", () => {
	assert.deepEqual(eventDates("2026-12-06", null), [
		"2026-12-06",
		"2026-12-07",
		"2026-12-05",
	]);
	assert.deepEqual(eventDates("2026-12-06", "2026-12-01").at(-1), "2026-12-01");
	// More than a week ahead can't be planned.
	assert.equal(eventDates("2026-12-06", "2026-12-20").length, 3);
});

test("wholeUnits reads typed figures and unitsShown writes them back", () => {
	assert.equal(wholeUnits("6 500 Ft"), 6500);
	assert.equal(wholeUnits(""), null);
	assert.equal(wholeUnits("999999999"), 10_000_000);
	assert.equal(sp(unitsShown(6500)), "6 500");
	assert.equal(unitsShown(null), "");
});

test("roomShare and roomLine compare the plan with the room", () => {
	const fits = roomShare(plan());
	assert.ok(fits);
	assert.equal(fits.fits, true);
	assert.equal(fits.left.amount, "2000");
	assert.match(roomLine(plan()), /left of .* your budget for a day\.$/);
	const over = plan({ expected: huf(15000) });
	assert.equal(roomShare(over)?.fits, false);
	assert.match(roomLine(over), /over your budget for a day\.$/);
	const balance = plan({ room: { kind: "balance", amount: huf(20000) } });
	assert.match(roomLine(balance), /safe to spend\.$/);
	assert.equal(roomShare(plan({ room: null })), null);
	assert.match(roomLine(plan({ room: null })), /balance or a budget/);
});

test("itemTime says the hours, all day or any time", () => {
	assert.equal(itemTime(item()), "19:00–21:00");
	assert.equal(itemTime(item({ startMin: null, endMin: null })), "Any time");
	assert.equal(itemTime(item({ startMin: 0, endMin: 1440 })), "All day");
});

test("itemOutcome and planOutcome read plan against actual", () => {
	assert.equal(itemOutcome(item()), null);
	assert.equal(itemOutcome(item({ actual: huf(8000) })), "As planned");
	assert.equal(itemOutcome(item({ actual: huf(7990) })), "As planned");
	assert.equal(sp(itemOutcome(item({ actual: huf(6500) }))), "1 500 Ft under");
	assert.equal(sp(itemOutcome(item({ actual: huf(9000) }))), "1 000 Ft over");
	assert.equal(planOutcome(plan({ set: false, spent: huf(1) })), null);
	assert.equal(
		planOutcome(plan({ set: true, spent: huf(10050) })),
		"Right on the plan",
	);
	assert.equal(
		sp(planOutcome(plan({ set: true, spent: huf(8000) }))),
		"2 000 Ft under the plan",
	);
});

test("planBars scales plans with the spent bars", () => {
	const day = (date: string, spent: number, expected: number | null): Day =>
		({
			date,
			spent: huf(spent),
			plan:
				expected === null
					? null
					: { set: true, items: 1, expected: huf(expected) },
		}) as Day;
	const bars = planBars([day("a", 4000, null), day("b", 0, 8000)]);
	assert.equal(bars.get("b"), 1);
	assert.equal(bars.has("a"), false);
});

test("planRow shows today's plan by day and tomorrow's from the evening", () => {
	const today = { set: true, items: 2, expected: huf(6500) };
	const tomorrow = { set: false, items: 3, expected: huf(9000) };
	const morning = planRow({ hour: 9, today, tomorrow });
	assert.equal(morning.title, "Today's plan");
	assert.equal(morning.tomorrow, false);
	const evening = planRow({ hour: 18, today, tomorrow });
	assert.equal(evening.title, "Plan tomorrow");
	assert.match(evening.detail, /^3 in your calendar/);
	const set = planRow({
		hour: 18,
		today,
		tomorrow: { ...tomorrow, set: true },
	});
	assert.equal(set.title, "Tomorrow's plan");
	const empty = planRow({ hour: 9, today: null, tomorrow: null });
	assert.equal(empty.title, "Plan tomorrow");
});

test("itemClock puts the start over how long", () => {
	assert.deepEqual(itemClock(item()), { start: "19:00", length: "2 h" });
	assert.deepEqual(itemClock(item({ startMin: 540, endMin: 630 })), {
		start: "09:00",
		length: "1½ h",
	});
	assert.equal(itemClock(item({ startMin: 590, endMin: 780 })).length, "3 h");
	assert.deepEqual(
		itemClock(item({ startMin: 540, endMin: 585 })).length,
		"45 min",
	);
	assert.deepEqual(itemClock(item({ startMin: null, endMin: null })), {
		start: "Any time",
		length: null,
	});
});

test("restActual is the day's spending outside the items", () => {
	const p = plan({
		when: "past",
		set: true,
		spent: huf(10020),
		items: [item({ actual: huf(2740) }), item({ id: "i2", actual: huf(1790) })],
	});
	assert.deepEqual(restActual(p), huf(5490));
	assert.equal(restActual(plan()), null);
});
