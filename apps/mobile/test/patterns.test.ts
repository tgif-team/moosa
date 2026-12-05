import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal, Pattern, Transaction } from "@moosa/shared";
import {
	coveringGoal,
	dayShares,
	emptyCopy,
	evidenceRow,
	fineMessage,
	OCCASIONS_MAX,
	occasions,
	patternCount,
	patternFraction,
	patternKind,
	patternQuestion,
	patternState,
	patternSummary,
	patternTitle,
	pickLead,
	segmentLayout,
	shortDay,
	visibleDays,
	weeklyAbout,
} from "../lib/patterns.ts";

const id = (n: number) =>
	`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const buy = (
	n: number,
	amount: string,
	merchantName: string | null,
): Transaction => ({
	id: id(n),
	money: { amount, currency: "HUF" },
	merchantRaw: `RAW ${n}`,
	merchantName,
	category: "fast_food",
	occurredAt: "2026-12-01T17:20:00Z",
	source: "seed",
});

const pattern = (
	n: number,
	category: string,
	situation: Pattern["situation"],
	coveredByGoalId: string | null = null,
): Pattern => ({
	id: id(n),
	situation,
	category,
	matched: 5,
	of: 6,
	typicalTime: "17:20",
	usualCost: { amount: "3450", currency: "HUF" },
	weeklyCost: { amount: "8000", currency: "HUF" },
	evidence: [{ date: "2026-12-01", transactions: [buy(n, "3450", "KFC")] }],
	sentence: "ignored",
	verdict: "none",
	coveredByGoalId,
});

const longTuesdays: Pattern["situation"] = {
	kind: "long_weekday",
	weekday: "tue",
	timeOfDay: null,
	label: "long Tuesdays",
};
const saturdays: Pattern["situation"] = {
	kind: "weekday",
	weekday: "sat",
	timeOfDay: null,
	label: "Saturdays",
};
const deadlines: Pattern["situation"] = {
	kind: "deadline",
	weekday: null,
	timeOfDay: null,
	label: "deadline days",
};
const band = (
	timeOfDay: NonNullable<Pattern["situation"]["timeOfDay"]>,
): Pattern["situation"] => ({
	kind: "time_of_day",
	weekday: null,
	timeOfDay,
	label: `${timeOfDay}s`,
});

const deliveryLimit: Goal = {
	id: id(90),
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const fastFoodSwap: Goal = {
	id: id(91),
	type: "swap",
	originalWords: "On Tuesdays, groceries over fast food.",
	situation: "Tuesdays",
	avoid: "fast_food",
	prefer: "groceries",
};
const trip: Goal = {
	id: id(92),
	type: "save_toward",
	originalWords: "a trip",
	target: { amount: "200000", currency: "HUF" },
	by: "2027-03-01",
};

const bars = pattern(1, "bars", saturdays);
// The server says which goal covers a pattern; the limit on delivery does.
const delivery = pattern(2, "delivery", deadlines, id(90));
const fastFood = pattern(3, "fast_food", longTuesdays);

test("patterns: the title names the spending, then the situation", () => {
	assert.equal(patternTitle(fastFood), "Fast food on long Tuesdays");
	assert.equal(patternTitle(bars), "Bars on Saturdays");
	assert.equal(patternTitle(delivery), "Food delivery on deadline days");
	assert.equal(
		patternTitle({ category: "coffee", situation: band("night") }),
		"Coffee at night",
	);
	assert.equal(
		patternTitle({ category: "coffee", situation: band("morning") }),
		"Coffee in the morning",
	);
});

test("patterns: the count, its share of the bar and the spoken summary", () => {
	assert.deepEqual(patternCount(fastFood), {
		value: "5",
		unit: "of the last 6",
	});
	assert.equal(patternFraction(fastFood), 5 / 6);
	assert.equal(patternFraction({ matched: 0, of: 0 }), 0);
	assert.equal(
		patternSummary(fastFood),
		"5 of your last 6 long Tuesdays included fast food",
	);
});

test("patterns: an about-a-week amount is rounded to the hundred", () => {
	const huf = (amount: string) => ({ amount, currency: "HUF" });
	assert.deepEqual(weeklyAbout(huf("2455")), {
		value: "2\u00A0500",
		unit: "Ft",
	});
	assert.deepEqual(weeklyAbout(huf("8056.67")), {
		value: "8\u00A0100",
		unit: "Ft",
	});
	assert.deepEqual(weeklyAbout(huf("40")), { value: "40", unit: "Ft" });
	assert.equal(weeklyAbout(huf("0")), null);
	assert.deepEqual(weeklyAbout({ amount: "12.5", currency: "EUR" }), {
		value: "12.50",
		unit: "EUR",
	});
});

test("patterns: the covering goal is the one the server names", () => {
	assert.equal(coveringGoal([trip, deliveryLimit], delivery), deliveryLimit);
	assert.equal(coveringGoal([trip, deliveryLimit], fastFood), undefined);
	assert.equal(coveringGoal([], bars), undefined);
	// The phone no longer guesses from words: a goal naming the category
	// covers nothing unless the server says so.
	assert.equal(coveringGoal([fastFoodSwap], fastFood), undefined);
	// Named, but not loaded (yet, or deleted since).
	assert.equal(coveringGoal([], delivery), undefined);
});

test("patterns: open, or covered once its goal is loaded", () => {
	assert.equal(patternState(fastFood, [deliveryLimit]), "open");
	assert.equal(patternState(delivery, [deliveryLimit]), "covered");
	assert.equal(patternState(delivery, []), "open");
	assert.equal(
		patternState({ ...fastFood, coveredByGoalId: fastFoodSwap.id }, [
			fastFoodSwap,
		]),
		"covered",
	);
});

test("patterns: the lead is the chosen one, else the first still open", () => {
	const all = [bars, delivery, fastFood];
	const goals = [deliveryLimit];
	assert.equal(pickLead(all, goals, null), bars);
	assert.equal(pickLead([delivery, fastFood], goals, null), fastFood);
	assert.equal(pickLead(all, goals, fastFood.id), fastFood);
	// A choice that has since gone (answered "fine") falls back.
	assert.equal(pickLead(all, goals, id(99)), bars);
	assert.equal(pickLead([delivery], goals, null), delivery);
	assert.equal(pickLead([], goals, null), null);
});

test("patterns: a day reads as weekday, day and short month", () => {
	assert.equal(shortDay("2026-12-01"), "Tue 1 Dec");
	assert.equal(shortDay("2026-11-28"), "Sat 28 Nov");
	assert.equal(shortDay("2027-01-03"), "Sun 3 Jan");
});

test("patterns: an evidence day is one row with the day's total", () => {
	assert.deepEqual(
		evidenceRow({
			date: "2026-12-01",
			transactions: [buy(1, "3450", "Burger King")],
		}),
		{
			title: "Tue 1 Dec",
			subtitle: "Burger King",
			money: { amount: "3450", currency: "HUF" },
			transactionId: id(1),
		},
	);
	const two = evidenceRow({
		date: "2026-11-24",
		transactions: [buy(2, "2000", "Burger King"), buy(3, "990", "KFC")],
	});
	assert.equal(two.subtitle, "Burger King and 1 more");
	assert.deepEqual(two.money, { amount: "2990", currency: "HUF" });
	assert.equal(two.transactionId, id(2));
	// The same place twice is still one place; no name falls back to the raw one.
	assert.equal(
		evidenceRow({
			date: "2026-11-24",
			transactions: [buy(4, "1", "KFC"), buy(5, "1", "KFC")],
		}).subtitle,
		"KFC",
	);
	assert.equal(
		evidenceRow({ date: "2026-11-24", transactions: [buy(6, "1", null)] })
			.subtitle,
		"RAW 6",
	);
	// Never added across currencies: the day's total is in the first one.
	const mixed = evidenceRow({
		date: "2026-11-24",
		transactions: [
			buy(7, "2000", "KFC"),
			{
				...buy(8, "12.5", "Burger King"),
				money: { amount: "12.5", currency: "EUR" },
			},
			buy(9, "990", "KFC"),
		],
	});
	assert.deepEqual(mixed.money, { amount: "2990", currency: "HUF" });
});

test("patterns: two days show until the rest is asked for", () => {
	assert.deepEqual(visibleDays([1, 2, 3, 4, 5], false), [1, 2]);
	assert.deepEqual(visibleDays([1, 2, 3, 4, 5], true), [1, 2, 3, 4, 5]);
	assert.deepEqual(visibleDays([1, 2], false), [1, 2]);
});

test("patterns: the words for Fine and for an empty tab", () => {
	assert.equal(
		fineMessage("fast_food"),
		"Moosa won't bring up fast food patterns again, and these purchases count as a treat on purpose in your score, up to any limit you've set for them.",
	);
	assert.equal(emptyCopy(true).title, "Learning you");
	assert.equal(emptyCopy(false).title, "Nothing repeats yet");
	for (const copy of [emptyCopy(true), emptyCopy(false)])
		assert.ok(copy.body.endsWith("."));
});

test("a care pattern asks for a plan, the others whether to change", () => {
	assert.equal(patternQuestion({}), "Would you like to change this?");
	assert.equal(
		patternQuestion({ care: null }),
		"Would you like to change this?",
	);
	assert.equal(
		patternQuestion({
			care: {
				kind: "hard_day",
				question: "Want a plan for those days?",
				option: {
					line: "You could pack something for those days.",
					source: "idea",
					sourceNote: "A general idea, not a specific place.",
				},
			},
		}),
		"Want a plan for those days?",
	);
});

test("patterns: the kind of situation, as a short line above the name", () => {
	const plain = (kind: Pattern["situation"]["kind"]) => ({
		kind,
		weekday: null,
		timeOfDay: null,
		label: "x",
	});
	assert.equal(patternKind(longTuesdays), "Long days");
	assert.equal(patternKind(plain("long_day")), "Long days");
	assert.equal(patternKind(saturdays), "Weekends");
	assert.equal(patternKind({ ...saturdays, weekday: "sun" }), "Weekends");
	assert.equal(patternKind({ ...saturdays, weekday: "wed" }), "Weekdays");
	assert.equal(patternKind(deadlines), "Deadlines");
	assert.equal(patternKind(plain("gym_day")), "Training days");
	assert.equal(patternKind(band("night")), "Time of day");
	assert.equal(patternKind(plain("long_since_food")), "Long gaps without food");
});

test("patterns: without dates, the occasions it happened come first", () => {
	assert.deepEqual(occasions({ matched: 5, of: 6 }), [
		true,
		true,
		true,
		true,
		true,
		false,
	]);
	assert.deepEqual(occasions({ matched: 3, of: 3 }), [true, true, true]);
	// More than can be told apart at a glance: the plain bar instead.
	assert.equal(occasions({ matched: 9, of: OCCASIONS_MAX + 1 }), null);
	assert.equal(occasions({ matched: 9, of: OCCASIONS_MAX })?.length, 12);
	// Never more filled than there were occasions.
	assert.deepEqual(occasions({ matched: 4, of: 3 }), [true, true, true]);
	assert.equal(occasions({ matched: 0, of: 0 }), null);
});

test("patterns: with the dates, the occasions in date order (#204)", () => {
	const occasion = (date: string, happened: boolean) => ({ date, happened });
	// 5 of the last 6, skipped on the second oldest.
	assert.deepEqual(
		occasions({
			matched: 5,
			of: 6,
			occasions: [
				occasion("2026-10-27", true),
				occasion("2026-11-03", false),
				occasion("2026-11-10", true),
				occasion("2026-11-17", true),
				occasion("2026-11-24", true),
				occasion("2026-12-01", true),
			],
		}),
		[true, false, true, true, true, true],
	);
	// Oldest first whatever order they come in.
	assert.deepEqual(
		occasions({
			matched: 2,
			of: 3,
			occasions: [
				occasion("2026-12-01", false),
				occasion("2026-11-17", true),
				occasion("2026-11-24", true),
			],
		}),
		[true, true, false],
	);
	// Dates that do not add up to the count: filled first, as without them.
	assert.deepEqual(
		occasions({
			matched: 2,
			of: 3,
			occasions: [occasion("2026-11-24", false), occasion("2026-12-01", true)],
		}),
		[true, true, false],
	);
	assert.deepEqual(
		occasions({
			matched: 2,
			of: 3,
			occasions: [
				occasion("2026-11-17", false),
				occasion("2026-11-24", false),
				occasion("2026-12-01", true),
			],
		}),
		[true, true, false],
	);
	// Too many to tell apart stays the plain bar, dates or not.
	assert.equal(
		occasions({
			matched: 13,
			of: OCCASIONS_MAX + 1,
			occasions: Array.from({ length: OCCASIONS_MAX + 1 }, (_, i) =>
				occasion(`2026-11-${String(i + 1).padStart(2, "0")}`, true),
			),
		}),
		null,
	);
});

test("patterns: segments share the width, with a gap between each", () => {
	assert.deepEqual(segmentLayout(100, 4, 4), [
		{ left: 0, width: 22 },
		{ left: 26, width: 22 },
		{ left: 52, width: 22 },
		{ left: 78, width: 22 },
	]);
	assert.deepEqual(segmentLayout(50, 1, 4), [{ left: 0, width: 50 }]);
	// Not measured yet: nothing to draw.
	assert.deepEqual(segmentLayout(0, 6, 4), []);
	assert.deepEqual(segmentLayout(100, 0, 4), []);
});

test("patterns: each day's spending as a share of the biggest day", () => {
	const day = (date: string, ...amounts: string[]) => ({
		date,
		transactions: amounts.map((a, i) => buy(i, a, "KFC")),
	});
	assert.deepEqual(
		dayShares([
			day("2026-12-01", "4000"),
			day("2026-11-24", "1000", "1000"),
			day("2026-11-17", "1500"),
		]),
		[1, 0.5, 0.375],
	);
	assert.deepEqual(dayShares([day("2026-12-01", "0")]), [0]);
	assert.deepEqual(dayShares([]), []);
});
