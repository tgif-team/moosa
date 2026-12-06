import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type Goal,
	type ReviewRangeItem,
	tierForScore,
	WEEK_LEVEL_BAND,
	WEEK_TREND_DAYS,
	WEEK_TREND_MIN_DAYS,
	type WeekGoal,
} from "@moosa/shared";
import { formatMoney, localDate } from "../lib/display.ts";
import {
	answerLine,
	autoAnswers,
	checkInWeekStart,
	columnFill,
	columnLabel,
	dateOf,
	dayHeading,
	dayLabel,
	goalChanged,
	inCheckInWindow,
	isReviewDay,
	lastSevenDays,
	MIN_COLUMN_FILL,
	parseWeekAnswers,
	remapSelection,
	selectionFor,
	serializeWeekAnswers,
	shiftDate,
	showWeekCard,
	weekCard,
	weekdayLetter,
	weekdayName,
	weekGoalCard,
	weekRangeLabel,
} from "../lib/week.ts";

test("the seven days end today, oldest first", () => {
	assert.deepEqual(lastSevenDays("2026-12-06"), [
		"2026-11-30",
		"2026-12-01",
		"2026-12-02",
		"2026-12-03",
		"2026-12-04",
		"2026-12-05",
		"2026-12-06",
	]);
	assert.equal(shiftDate("2026-12-01", -1), "2026-11-30");
});

test("the seven days follow the Budapest date, not the device's", () => {
	// 23:30 UTC on 5 Dec is already 6 Dec in Budapest.
	const today = localDate(new Date("2026-12-05T23:30:00Z"));
	assert.equal(lastSevenDays(today).at(-1), "2026-12-06");
});

test("weekday words", () => {
	assert.equal(weekdayName("2026-12-02"), "Wednesday");
	assert.equal(weekdayLetter("2026-12-02"), "W");
	assert.equal(dayHeading("2026-12-02"), "Wednesday 2 Dec");
});

test("a column's fill", () => {
	assert.equal(columnFill(null), 0);
	assert.equal(columnFill(3), MIN_COLUMN_FILL);
	assert.equal(columnFill(72), 0.72);
	assert.equal(columnFill(100), 1);
});

test("a column's spoken label", () => {
	assert.equal(
		columnLabel({
			date: "2026-12-02",
			stage: "full",
			score: 41,
			tier: { key: "yellow", label: "Steady" },
		}),
		"Wednesday, 41, Steady",
	);
	assert.equal(
		columnLabel({
			date: "2026-12-04",
			stage: "learning",
			score: null,
			tier: null,
		}),
		"Friday, still learning",
	);
});

test("a score of 0 still draws the minimum fill", () => {
	assert.equal(columnFill(0), MIN_COLUMN_FILL);
});

test("a scored day without a tier is read as its score alone", () => {
	assert.equal(
		columnLabel({
			date: "2026-12-02",
			stage: "full",
			score: 41,
			tier: null,
		}),
		"Wednesday, 41",
	);
});

test("a tapped date and the pills agree", () => {
	assert.equal(selectionFor("2026-12-06", "2026-12-06"), "Today");
	assert.equal(selectionFor("2026-12-05", "2026-12-06"), "Yesterday");
	assert.equal(selectionFor("2026-12-02", "2026-12-06"), "2026-12-02");
	assert.equal(dateOf("Today", "2026-12-06"), "2026-12-06");
	assert.equal(dateOf("Yesterday", "2026-12-06"), "2026-12-05");
	assert.equal(dateOf("2026-12-02", "2026-12-06"), "2026-12-02");
	assert.equal(dayLabel("Today"), "Today");
	assert.equal(dayLabel("2026-12-02"), "Wednesday");
	assert.equal(isReviewDay("2026-12-02"), false);
});

test("a picked day that left the seven columns overnight goes back to Yesterday", () => {
	// Picked on 6 Dec as the oldest column; on 7 Dec the columns start at 1 Dec.
	assert.equal(remapSelection("2026-11-30", "2026-12-06"), "2026-11-30");
	assert.equal(remapSelection("2026-11-30", "2026-12-07"), "Yesterday");
});

test("a picked date that is yesterday or today lights its pill", () => {
	assert.equal(remapSelection("2026-12-06", "2026-12-07"), "Yesterday");
	assert.equal(remapSelection("2026-12-07", "2026-12-07"), "Today");
});

test("the pills and a day still in the week stay as picked after midnight", () => {
	assert.equal(remapSelection("Today", "2026-12-07"), "Today");
	assert.equal(remapSelection("Yesterday", "2026-12-07"), "Yesterday");
	assert.equal(remapSelection("2026-12-03", "2026-12-07"), "2026-12-03");
});

const huf = (amount: string) => ({ amount, currency: "HUF" });

const limit10k: Goal = {
	id: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
	type: "limit",
	originalWords: "order less delivery",
	subject: "delivery",
	cap: huf("10000"),
	period: "week",
};

const deliveryOverBy3500: WeekGoal = {
	goalId: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
	kind: "limit_week",
	label: "order less delivery",
	subject: "delivery",
	cap: huf("10000"),
	spent: huf("13500"),
	over: huf("3500"),
	outcome: "slipped",
};

test("which week the check-in shows", () => {
	assert.equal(checkInWeekStart("2026-12-05"), "2026-11-30"); // Saturday
	assert.equal(checkInWeekStart("2026-12-06"), "2026-11-30"); // Sunday
	assert.equal(checkInWeekStart("2026-12-07"), "2026-11-30"); // Monday: the week that just ended
	assert.equal(checkInWeekStart("2026-12-08"), "2026-12-07"); // Tuesday
	assert.equal(
		weekRangeLabel("2026-11-30", "2026-12-06", false),
		"30 Nov to 6 Dec, so far",
	);
	assert.equal(
		weekRangeLabel("2026-11-30", "2026-12-06", true),
		"30 Nov to 6 Dec",
	);
});

test("the Today card's window: Sunday 18:00 through Monday, Budapest", () => {
	assert.equal(inCheckInWindow(new Date("2026-12-06T16:59:00Z")), false);
	assert.equal(inCheckInWindow(new Date("2026-12-06T17:00:00Z")), true);
	assert.equal(inCheckInWindow(new Date("2026-12-07T22:59:00Z")), true);
	assert.equal(inCheckInWindow(new Date("2026-12-07T23:00:00Z")), false);
});

test("the Today card counts only current goals", () => {
	const sunday = new Date("2026-12-06T18:00:00Z");
	assert.equal(showWeekCard(sunday, ["a", "b"], { a: "keep" }), true);
	assert.equal(
		showWeekCard(sunday, ["a", "b"], { a: "keep", b: "adjust" }),
		false,
	);
	assert.equal(showWeekCard(sunday, ["a"], { a: "keep", gone: "drop" }), false);
	assert.equal(showWeekCard(sunday, [], {}), false);
	assert.equal(
		showWeekCard(new Date("2026-12-03T12:00:00Z"), ["a"], {}),
		false,
	);
});

test("stored answers: stale or broken text is an empty set", () => {
	const stored = serializeWeekAnswers("2026-11-30", { a: "keep" });
	assert.deepEqual(parseWeekAnswers(stored, "2026-11-30"), { a: "keep" });
	assert.deepEqual(parseWeekAnswers(stored, "2026-12-07"), {});
	assert.deepEqual(parseWeekAnswers("{not json", "2026-11-30"), {});
	assert.deepEqual(parseWeekAnswers(null, "2026-11-30"), {});
	assert.deepEqual(
		parseWeekAnswers(
			JSON.stringify({
				start: "2026-11-30",
				answers: { a: "maybe", b: "drop" },
			}),
			"2026-11-30",
		),
		{ b: "drop" },
	);
});

test("Adjust counts only when the goal really changed", () => {
	assert.equal(goalChanged(limit10k, limit10k), false);
	assert.equal(goalChanged(limit10k, { ...limit10k, cap: huf("15000") }), true);
	assert.equal(goalChanged(limit10k, undefined), false);
});

test("the same goal with its keys in another order is not a change", () => {
	const reordered = {
		period: limit10k.period,
		cap: { currency: "HUF", amount: "10000" },
		subject: limit10k.subject,
		originalWords: limit10k.originalWords,
		type: limit10k.type,
		id: limit10k.id,
	} as Goal;
	assert.equal(goalChanged(limit10k, reordered), false);
	assert.equal(
		goalChanged(limit10k, { ...reordered, cap: huf("12000") } as Goal),
		true,
	);
});

const swapGoal: Goal = {
	id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
	type: "swap",
	originalWords: "cook more",
	situation: "weeknight dinners",
	avoid: "delivery",
	prefer: "groceries",
};

test("autoAnswers: a goal edited in the editor is adjusted", () => {
	const opened = [limit10k, swapGoal];
	const edited = { ...limit10k, cap: huf("15000") };
	assert.deepEqual(
		autoAnswers([limit10k.id, swapGoal.id], {}, [edited, swapGoal], (id) =>
			opened.find((g) => g.id === id),
		),
		{ [limit10k.id]: "adjust" },
	);
});

test("autoAnswers: a goal removed in Settings is dropped", () => {
	const opened = [limit10k, swapGoal];
	assert.deepEqual(
		autoAnswers([limit10k.id, swapGoal.id], {}, [swapGoal], (id) =>
			opened.find((g) => g.id === id),
		),
		{ [limit10k.id]: "drop" },
	);
});

test("autoAnswers: an answered goal is left as it is", () => {
	const opened = [limit10k];
	const edited = { ...limit10k, cap: huf("15000") };
	assert.deepEqual(
		autoAnswers([limit10k.id], { [limit10k.id]: "keep" }, [edited], (id) =>
			opened.find((g) => g.id === id),
		),
		{},
	);
	assert.deepEqual(
		autoAnswers([limit10k.id], { [limit10k.id]: "keep" }, [], (id) =>
			opened.find((g) => g.id === id),
		),
		{},
	);
});

test("autoAnswers: after Change, only a new edit counts as adjusting", () => {
	// Edited once, then Change took the "Adjusted" back: the edited goal is
	// the new baseline, so nothing is answered until it changes again.
	const edited = { ...limit10k, cap: huf("15000") };
	const baseline = new Map([[limit10k.id, edited]]);
	const before = (id: string) =>
		baseline.get(id) ?? (id === limit10k.id ? limit10k : undefined);
	assert.deepEqual(autoAnswers([limit10k.id], {}, [edited], before), {});
	const editedAgain = { ...limit10k, cap: huf("20000") };
	assert.deepEqual(autoAnswers([limit10k.id], {}, [editedAgain], before), {
		[limit10k.id]: "adjust",
	});
});

test("autoAnswers: an untouched goal stays unanswered", () => {
	assert.deepEqual(
		autoAnswers([limit10k.id], {}, [limit10k], () => limit10k),
		{},
	);
});

test("the persona's delivery card", () => {
	const card = weekGoalCard(deliveryOverBy3500, false);
	assert.equal(card.tag.label, "Over so far");
	assert.equal(
		card.headline?.note,
		`of ${formatMoney(huf("10000"))} this week`,
	);
	assert.equal(card.line, `Went over by ${formatMoney(huf("3500"))}`);
	assert.equal(card.bar, 1);
	assert.equal(weekGoalCard(deliveryOverBy3500, true).tag.label, "Slipped");
});

test("a held weekly limit", () => {
	const held: WeekGoal = {
		...deliveryOverBy3500,
		spent: huf("7200"),
		over: huf("0"),
		outcome: "held",
	};
	const card = weekGoalCard(held, false);
	assert.equal(card.tag.label, "Holding so far");
	assert.equal(card.tag.variant, "solid");
	assert.equal(card.line, null);
	assert.equal(card.bar, 0.72);
	assert.equal(weekGoalCard(held, true).tag.label, "Held");
});

test("a monthly limit explains how it slipped", () => {
	const month: WeekGoal = {
		goalId: "m",
		kind: "limit_month",
		label: "order less delivery",
		subject: "delivery",
		cap: huf("40000"),
		spent: huf("45000"),
		evenPace: huf("30000"),
		outcome: "slipped",
	};
	const over = weekGoalCard(month, true);
	assert.equal(
		over.headline?.note,
		`of ${formatMoney(huf("40000"))} this month`,
	);
	assert.equal(over.line, `Went over by ${formatMoney(huf("5000"))}`);
	const ahead = weekGoalCard({ ...month, spent: huf("35000") }, true);
	assert.equal(
		ahead.line,
		`Ahead of an even pace, which is ${formatMoney(huf("30000"))} by now`,
	);
});

test("a daily limit counts days", () => {
	const day: WeekGoal = {
		goalId: "d",
		kind: "limit_day",
		label: "coffee",
		subject: "coffee",
		cap: huf("1500"),
		daysHeld: 4,
		daysCounted: 6,
		outcome: "slipped",
	};
	const card = weekGoalCard(day, false);
	assert.equal(card.headline?.value, "4");
	assert.equal(card.headline?.unit, "of 6 days");
	assert.equal(card.headline?.note, `within ${formatMoney(huf("1500"))} a day`);
	assert.equal(card.bar, 4 / 6);
});

test("a swap with no hits has no data", () => {
	const swap: WeekGoal = {
		goalId: "s",
		kind: "swap",
		label: "walk instead of taxi",
		avoid: "taxi",
		prefer: "walking",
		avoidCount: 0,
		preferCount: 0,
		outcome: "no_data",
	};
	const card = weekGoalCard(swap, true);
	assert.equal(card.headline, null);
	assert.equal(card.bar, null);
	assert.equal(card.line, null);
	assert.equal(card.tag.label, "No data yet");
	assert.equal(card.tag.variant, "soft");
	const some = weekGoalCard(
		{ ...swap, avoidCount: 1, preferCount: 3, outcome: "held" },
		true,
	);
	assert.equal(some.headline?.value, "3");
	assert.equal(some.headline?.unit, "of 4");
	assert.equal(some.headline?.note, "times you chose walking");
	assert.equal(some.bar, 0.75);
	assert.equal(some.line, null);
	assert.equal(some.tag.label, "Held");
});

test("a swap names a two-word category in words, not its key", () => {
	const card = weekGoalCard(
		{
			goalId: "s2",
			kind: "swap",
			label: "fast food over delivery",
			avoid: "delivery",
			prefer: "fast_food",
			avoidCount: 1,
			preferCount: 2,
			outcome: "held",
		},
		true,
	);
	assert.equal(card.headline?.note, "times you chose fast food");
});

test("a slipped swap on an unfinished week is slipped, not over, so far", () => {
	const swap: WeekGoal = {
		goalId: "s3",
		kind: "swap",
		label: "coffee at home",
		avoid: "cafe",
		prefer: "groceries",
		avoidCount: 4,
		preferCount: 1,
		outcome: "slipped",
	};
	assert.equal(weekGoalCard(swap, false).tag.label, "Slipped so far");
	assert.equal(weekGoalCard(swap, true).tag.label, "Slipped");
	// The limit kinds keep "Over so far".
	assert.equal(
		weekGoalCard(deliveryOverBy3500, false).tag.label,
		"Over so far",
	);
});

test("a limit with no data shows nothing under the tag", () => {
	const card = weekGoalCard(
		{ ...deliveryOverBy3500, outcome: "no_data" },
		false,
	);
	assert.equal(card.headline, null);
	assert.equal(card.bar, null);
	assert.equal(card.line, null);
});

test("a saving goal says Moosa cannot see savings yet", () => {
	const save: WeekGoal = {
		goalId: "v",
		kind: "save_toward",
		label: "save for a trip",
		target: huf("200000"),
		by: "2027-03-01",
		outcome: "no_data",
	};
	const card = weekGoalCard(save, true);
	assert.equal(card.headline?.note, "by 1 March 2027");
	assert.equal(card.bar, null);
	assert.equal(card.line, "Moosa can't see your savings yet.");

	const weekly = weekGoalCard(
		{ ...save, by: "2026-12-13", every: "week" },
		true,
	);
	assert.ok(weekly.headline?.note.startsWith("this week, by "));
	assert.equal(weekly.headline?.note, "this week, by 13 December 2026");
});

test("answer lines", () => {
	assert.equal(answerLine("keep"), "Kept");
	assert.equal(answerLine("adjust"), "Adjusted");
	assert.equal(answerLine("drop"), "Dropped");
});

// weekCard: 28 days ending Sunday 6 Dec 2026, so the fourth of the last seven
// is Thursday 3 Dec.
const WEEK_END = "2026-12-06";

function rangeOf(scores: (number | null)[]): ReviewRangeItem[] {
	const start = shiftDate(WEEK_END, 1 - scores.length);
	return scores.map((score, i) => ({
		date: shiftDate(start, i),
		stage: score === null ? "learning" : "full",
		score,
		tier: score === null ? null : tierForScore(score),
	}));
}

const usualOf = (score: number | null, n = WEEK_TREND_DAYS) =>
	Array.from({ length: n }, () => score);

test("weekCard: the trend constants come from shared", () => {
	assert.equal(WEEK_TREND_DAYS, 21);
	assert.equal(WEEK_TREND_MIN_DAYS, 7);
	assert.equal(WEEK_LEVEL_BAND, 3);
});

test("weekCard: a full week above its usual", () => {
	const card = weekCard(rangeOf([...usualOf(58), 60, 62, 64, 81, 58, 61, 62]));
	assert.equal(card.average, 64);
	assert.equal(card.usual, 58);
	assert.equal(card.chip, "+6 points");
	assert.equal(card.tier?.label, "Steady");
	assert.deepEqual(card.best, { day: "Thu", score: 81 });
	assert.deepEqual(card.inRhythm, { count: 1, of: 7 });
});

test("weekCard: within the band is level", () => {
	const card = weekCard(rangeOf([...usualOf(58), 60, 60, 60, 60, 60, 60, 60]));
	assert.equal(card.average, 60);
	assert.equal(card.chip, "Level");
});

test("weekCard: under the usual uses a real minus sign", () => {
	const card = weekCard(rangeOf([...usualOf(58), 53, 53, 53, 53, 53, 53, 53]));
	assert.equal(card.chip, "\u22125 points");
});

test("weekCard: too few usual days gives no usual and no chip", () => {
	const usual = [...usualOf(null, 15), ...usualOf(58, 6)];
	const card = weekCard(rangeOf([...usual, 60, 62, 64, 81, 58, 61, 62]));
	assert.equal(card.usual, null);
	assert.equal(card.chip, null);
	assert.equal(card.average, 64);
});

test("weekCard: learning days are left out of the figures", () => {
	const card = weekCard(
		rangeOf([...usualOf(58), null, null, 70, 70, 60, 60, 60]),
	);
	assert.equal(card.average, 64);
	assert.deepEqual(card.inRhythm, { count: 2, of: 5 });
});

test("weekCard: a score without a tier is not counted, as on the server", () => {
	const days = rangeOf([...usualOf(58), 60, 60, 60, 60, 60, 60, 90]);
	const last = days[days.length - 1];
	days[days.length - 1] = { ...last, tier: null };
	const card = weekCard(days);
	assert.equal(card.average, 60);
	assert.deepEqual(card.best, { day: "Mon", score: 60 });
	assert.deepEqual(card.inRhythm, { count: 0, of: 6 });
});

test("weekCard: a learning week has no figures", () => {
	const card = weekCard(rangeOf([...usualOf(58), ...usualOf(null, 7)]));
	assert.equal(card.average, null);
	assert.equal(card.tier, null);
	assert.equal(card.best, null);
	assert.equal(card.chip, null);
	assert.deepEqual(card.inRhythm, { count: 0, of: 0 });
});

test("weekCard: the earliest day wins a tie for best, as on the server", () => {
	const card = weekCard(rangeOf([...usualOf(58), 80, 60, 80, 60, 60, 60, 60]));
	assert.deepEqual(card.best, { day: "Mon", score: 80 });
});

test("weekCard: exactly the band away is not level", () => {
	const up = weekCard(rangeOf([...usualOf(58), 61, 61, 61, 61, 61, 61, 61]));
	assert.equal(up.chip, "+3 points");
	const down = weekCard(rangeOf([...usualOf(58), 55, 55, 55, 55, 55, 55, 55]));
	assert.equal(down.chip, "\u22123 points");
});

test("weekCard: fewer than seven days still works", () => {
	const card = weekCard(rangeOf([50, 70, 72]));
	assert.equal(card.average, 64);
	assert.equal(card.usual, null);
	assert.equal(card.chip, null);
	assert.deepEqual(card.best, { day: "Sun", score: 72 });
	assert.deepEqual(card.inRhythm, { count: 2, of: 3 });
	assert.deepEqual(weekCard([]).inRhythm, { count: 0, of: 0 });
});
