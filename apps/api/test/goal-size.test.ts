import assert from "node:assert/strict";
import { test } from "node:test";
import type { CreateGoal, Goal, Transaction } from "@moosa/shared";
import { draftGoals } from "../src/lib/goal-draft";
import {
	limitProgress,
	previousPeriods,
	saveProgress,
	usualOf,
} from "../src/lib/goal-progress";
import { askUsual, cutIn, sizeLimit } from "../src/lib/goal-size";
import { prepare } from "../src/lib/score/days";

const limit = (originalWords: string, cap = 15000): CreateGoal => ({
	type: "limit",
	originalWords,
	subject: "delivery",
	cap: { amount: String(cap), currency: "HUF" },
	period: "week",
});

test("cutIn reads an amount straight before less or kevesebb", () => {
	assert.equal(cutIn("15000 less a week on delivery"), 15000);
	assert.equal(cutIn("spend 15 000 Ft less on delivery"), 15000);
	assert.equal(cutIn("15k less on wolt"), 15000);
	assert.equal(cutIn("heti 15000-rel kevesebb ételrendelésre"), 15000);
	assert.equal(cutIn("heti 15 ezerrel kevesebb rendelés"), 15000);
	assert.equal(cutIn("5000 forinttal kevesebb kávé"), 5000);
	assert.equal(cutIn("Less food delivery, 10 000 Ft a week"), null);
	assert.equal(cutIn("spend less on delivery"), null);
});

test("#249: N less sets the limit at usual minus N, with both shown", () => {
	const sized = sizeLimit(limit("15000 less a week on delivery"), 50_200);
	assert.ok("goal" in sized && sized.goal.type === "limit");
	assert.equal(sized.goal.cap.amount, "35000");
	assert.equal(sized.goal.usual?.amount, "50000");
	assert.equal(sized.goal.cut?.amount, "15000");
});

test("#249: a cut as big as the usual asks instead", () => {
	const sized = sizeLimit(limit("15000 less on delivery"), 10_000);
	assert.ok("ask" in sized);
	assert.match(
		sized.ask,
		/usually spend about 10 000 Ft a week on food delivery/,
	);
});

test("#249: before Moosa knows the usual it asks one question", () => {
	const sized = sizeLimit(limit("15000 less on delivery"), null);
	assert.deepEqual(sized, {
		ask: "I don't know your usual on food delivery yet. About how much do you spend on it a week now?",
	});
	// No amount at all and still learning: the same question.
	assert.ok("ask" in sizeLimit(limit("spend less on delivery"), null));
});

test("#240: no amount starts 15 % under the usual, rounded to 500", () => {
	const sized = sizeLimit(limit("spend less on delivery", 10000), 7458);
	assert.ok("goal" in sized && sized.goal.type === "limit");
	assert.equal(sized.goal.cap.amount, "6500");
	assert.equal(sized.goal.usual?.amount, "7500");
	assert.equal(sized.goal.cut, undefined);
});

test("a limit the user named is kept, with the usual next to it", () => {
	const sized = sizeLimit(limit("delivery, 10 000 a week", 10000), 7458);
	assert.ok("goal" in sized && sized.goal.type === "limit");
	assert.equal(sized.goal.cap.amount, "10000");
	assert.equal(sized.goal.usual?.amount, "7500");
	// Learning: kept as said, no question.
	assert.deepEqual(sizeLimit(limit("delivery, 10 000 a week", 10000), null), {
		goal: limit("delivery, 10 000 a week", 10000),
	});
});

test("draftGoals sizes through the hook and reads the answer to the usual question", async () => {
	const seen: (number | null)[] = [];
	const result = await draftGoals(
		"about 20000",
		"2026-12-05",
		[
			{ from: "user", text: "5000 less a week on delivery" },
			{ from: "moosa", text: askUsual(limit("x") as never) },
		],
		async (goal, usualSaid) => {
			seen.push(usualSaid);
			return sizeLimit(goal, usualSaid);
		},
	);
	assert.deepEqual(seen.length > 0 ? seen[0] : null, 20000);
	assert.ok("goals" in result);
});

// --- progress -------------------------------------------------------------

let n = 0;
const tx = (at: string, amount: number, name = "Wolt"): Transaction => ({
	id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
	money: { amount: String(amount), currency: "HUF" },
	merchantRaw: name.toUpperCase(),
	merchantName: name,
	category: "delivery",
	occurredAt: `${at}T18:00:00.000Z`,
	source: "seed",
});

const GOAL: Goal = {
	...(limit("spend less on delivery", 6500) as Extract<
		CreateGoal,
		{ type: "limit" }
	>),
	id: "00000000-0000-4000-8000-0000000000aa",
};

// Sun 6 Dec 2026; the week is Mon 30 Nov – Sun 6 Dec.
const TODAY = "2026-12-06";
const history = [
	tx("2026-10-20", 3000, "Bolt Food"), // data starts here (learning ends)
	tx("2026-11-03", 12510),
	tx("2026-11-17", 13240),
	tx("2026-11-25", 4080, "Foodora"),
	tx("2026-11-30", 4600, "Foodora"),
	tx("2026-12-03", 7280),
	tx("2026-12-05", 6220),
];

const prepared = (transactions: Transaction[], goals: Goal[] = [GOAL]) =>
	prepare({ date: TODAY, transactions, contexts: [], goals });

test("previousPeriods gives the four full weeks before this one", () => {
	assert.deepEqual(previousPeriods(TODAY, "week"), [
		{ start: "2026-11-02", end: "2026-11-08" },
		{ start: "2026-11-09", end: "2026-11-15" },
		{ start: "2026-11-16", end: "2026-11-22" },
		{ start: "2026-11-23", end: "2026-11-29" },
	]);
});

test("usual is the average of the last four full weeks", () => {
	assert.equal(
		usualOf(prepared(history), GOAL, TODAY),
		(12510 + 13240 + 4080) / 4,
	);
	// Under two weeks of data: still learning.
	assert.equal(usualOf(prepared(history.slice(-2)), GOAL, TODAY), null);
});

test("limit progress: over, today marked, the three biggest purchases, trend", () => {
	const p = limitProgress(prepared(history), GOAL as never, TODAY);
	assert.equal(p.type, "limit");
	if (p.type !== "limit") return;
	assert.equal(p.state, "over");
	assert.equal(p.period.spent.amount, "18100");
	assert.equal(p.todayIndex, 6);
	assert.deepEqual(
		p.movers.map((m) => [m.name, m.money.amount]),
		[
			["Wolt", "7280"],
			["Wolt", "6220"],
			["Foodora", "4600"],
		],
	);
	assert.deepEqual(
		p.trend.map((t) => t.spent.amount),
		["12510", "0", "13240", "4080"],
	);
});

test("limit progress: close once past an even pace, on track under it", () => {
	const mid = "2026-12-02"; // Wednesday, day 3 of 7
	const p = (spent: number) =>
		limitProgress(
			prepare({
				date: mid,
				transactions: [tx("2026-10-01", 100), tx("2026-11-30", spent)],
				contexts: [],
				goals: [GOAL],
			}),
			GOAL as never,
			mid,
		).state;
	assert.equal(p(2000), "on_track");
	assert.equal(p(3500), "close");
	assert.equal(p(7000), "over");
});

test("saving progress: on track against a straight line, and what a week needs", () => {
	const japan: Goal = {
		id: "00000000-0000-4000-8000-0000000000bb",
		type: "save_toward",
		originalWords: "Japan trip next summer",
		target: { amount: "300000", currency: "HUF" },
		by: "2027-07-01",
	};
	const p = prepare({
		date: TODAY,
		transactions: [],
		contexts: [],
		goals: [japan],
		saving: { [japan.id]: { saved: "70000.00", from: "2026-10-12" } },
	});
	const got = saveProgress(p, japan as never, TODAY);
	assert.equal(got.type, "save_toward");
	if (got.type !== "save_toward") return;
	assert.equal(got.state, "on_track");
	assert.equal(got.saved?.amount, "70000");
	// 230 000 left over 207 days ≈ 7 778 a week.
	assert.equal(got.perWeek.amount, "7800");
	// Untracked: no savings seen.
	const none = saveProgress(
		prepare({ date: TODAY, transactions: [], contexts: [], goals: [japan] }),
		japan as never,
		TODAY,
	);
	assert.equal(none.type === "save_toward" && none.saved, null);
	assert.equal(none.state, "learning");
});
