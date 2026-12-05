import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type DailyReview,
	type GoalCheckIn,
	tierForScore,
} from "@moosa/shared";
import {
	type WeekDay,
	weeklySummary,
	weekOf,
	weekStartError,
} from "../../src/lib/review/weekly";
import { computeDailyReview } from "../../src/lib/score/index";
import { addDays } from "../score/helpers";
import { buildPersona } from "../score/persona";

const GOAL = "00000000-0000-4000-9000-000000000001";
const money = (n: number) => ({ amount: String(n), currency: "HUF" });

function day(
	date: string,
	score: number | null,
	checkIns: GoalCheckIn[] = [],
	purchases = 1,
): WeekDay {
	const review: DailyReview = {
		date,
		stage: score === null ? "learning" : "full",
		learning: {
			daysCounted: 10,
			daysNeeded: 7,
			purchasesCounted: 20,
			purchasesNeeded: 10,
		},
		score,
		tier: score === null ? null : tierForScore(score),
		contributors: [],
		insight: "A day.",
		goalCheckIns: checkIns,
		todaysRoom: null,
	};
	return { review, purchases };
}

function limit(
	period: "day" | "week" | "month",
	o: {
		cap: number;
		spent: number;
		pace?: number;
		status?: "under_pace" | "on_pace" | "over_pace" | "over_cap";
	},
): GoalCheckIn {
	return {
		type: "limit",
		goalId: GOAL,
		label: "spend less on delivery",
		subject: "delivery",
		period,
		periodStart: "2026-11-30",
		periodEnd: "2026-12-06",
		cap: money(o.cap),
		spentSoFar: money(o.spent),
		evenPaceToDate: money(o.pace ?? 0),
		yesterday: money(0),
		yesterdayShareOfCap: 0,
		status: o.status ?? "under_pace",
		todayRoom: money(0),
		daysLeft: 1,
		transactionIds: [],
	} as GoalCheckIn;
}

function swap(status: "on_track" | "slipping" | "no_data"): GoalCheckIn {
	return {
		type: "swap",
		goalId: GOAL,
		label: "cook more",
		avoid: "takeaway",
		prefer: "groceries",
		periodStart: "2026-11-30",
		periodEnd: "2026-12-06",
		avoidCount: 4,
		preferCount: 2,
		yesterdayAvoid: 0,
		yesterdayPrefer: 0,
		status,
		transactionIds: [],
	} as GoalCheckIn;
}

const saving: GoalCheckIn = {
	type: "save_toward",
	goalId: GOAL,
	label: "laptop",
	target: money(300000),
	by: "2027-03-01",
	daysLeft: 90,
	perDayNeeded: money(3333),
	status: "untracked",
} as GoalCheckIn;

const WEEK = [
	"2026-11-30",
	"2026-12-01",
	"2026-12-02",
	"2026-12-03",
	"2026-12-04",
	"2026-12-05",
	"2026-12-06",
];

/** `earlier` days at `prior` before the week, then the given scores. */
function weekDays(
	scores: (number | null)[],
	opts: { prior?: number | null; earlier?: number; last?: GoalCheckIn[] } = {},
): WeekDay[] {
	const earlier = opts.earlier ?? 21;
	const out: WeekDay[] = [];
	for (let i = earlier; i >= 1; i--)
		out.push(day(addDays("2026-11-30", -i), opts.prior ?? 57));
	for (const [i, s] of scores.entries())
		out.push(day(WEEK[i], s, i === scores.length - 1 ? (opts.last ?? []) : []));
	return out;
}

const FULL = [72, 58, 41, 66, null, 55, 33];

test("the week's window", () => {
	assert.deepEqual(weekOf("2026-11-30", "2026-12-06"), {
		start: "2026-11-30",
		end: "2026-12-06",
		through: "2026-12-06",
		complete: false,
	});
	assert.equal(weekOf("2026-11-30", "2026-12-02").through, "2026-12-02");
	// Sunday, the last day, is still running; the Monday after is finished,
	// and that Monday is the day the check-in shows the week.
	assert.equal(weekOf("2026-11-30", "2026-12-06").complete, false);
	assert.equal(weekOf("2026-11-30", "2026-12-07").complete, true);
	assert.equal(weekOf("2026-11-30", "2026-12-08").complete, true);
});

test("start must be a Monday that has begun", () => {
	const now = new Date("2026-12-06T10:00:00Z");
	assert.equal(weekStartError("2026-12-01", now), "start is not a Monday");
	assert.equal(weekStartError("2026-12-14", now), "start is in the future");
	assert.equal(weekStartError("2026-11-30", now), null);
});

test("average, best day and trend", () => {
	const s = weeklySummary(weekDays(FULL), "2026-11-30", "2026-12-06");
	assert.equal(s.average, 54);
	assert.equal(s.scoredDays, 6);
	assert.deepEqual(s.bestDay, {
		date: "2026-11-30",
		score: 72,
		tier: { key: "green", label: "In rhythm" },
	});
	assert.deepEqual(s.trend, {
		previousAverage: 57,
		delta: -3,
		direction: "down",
	});
});

test("best day on a tie is the earliest", () => {
	const s = weeklySummary(
		weekDays([50, 80, 60, 80]),
		"2026-11-30",
		"2026-12-03",
	);
	assert.equal(s.bestDay?.date, "2026-12-01");
});

test("a small change is level", () => {
	const s = weeklySummary(
		weekDays(FULL, { prior: 56 }),
		"2026-11-30",
		"2026-12-06",
	);
	assert.deepEqual(s.trend, {
		previousAverage: 56,
		delta: -2,
		direction: "level",
	});
});

test("a rise is up", () => {
	const s = weeklySummary(
		weekDays(FULL, { prior: 40 }),
		"2026-11-30",
		"2026-12-06",
	);
	assert.equal(s.trend?.direction, "up");
	assert.equal(s.trend?.delta, 14);
});

test("fewer than 7 scored earlier days gives no trend", () => {
	const s = weeklySummary(
		weekDays(FULL, { earlier: 6 }),
		"2026-11-30",
		"2026-12-06",
	);
	assert.equal(s.trend, null);
	const seven = weeklySummary(
		weekDays(FULL, { earlier: 7 }),
		"2026-11-30",
		"2026-12-06",
	);
	assert.notEqual(seven.trend, null);
});

test("a weekly limit over its cap slipped, under it held", () => {
	const over = weeklySummary(
		weekDays(FULL, {
			last: [limit("week", { cap: 10000, spent: 13500, status: "over_cap" })],
		}),
		"2026-11-30",
		"2026-12-06",
	);
	assert.deepEqual(
		{
			kind: over.goals[0].kind,
			outcome: over.goals[0].outcome,
			over: (over.goals[0] as { over: unknown }).over,
		},
		{
			kind: "limit_week",
			outcome: "slipped",
			over: { amount: "3500", currency: "HUF" },
		},
	);
	const held = weeklySummary(
		weekDays(FULL, { last: [limit("week", { cap: 10000, spent: 7200 })] }),
		"2026-11-30",
		"2026-12-06",
	);
	assert.equal(held.goals[0].outcome, "held");
	assert.equal(
		(held.goals[0] as { over: { amount: string } }).over.amount,
		"0",
	);
});

test("a monthly limit follows its pace", () => {
	const run = (status: "over_pace" | "on_pace" | "over_cap") =>
		weeklySummary(
			weekDays(FULL, {
				last: [
					limit("month", { cap: 40000, spent: 20000, pace: 15000, status }),
				],
			}),
			"2026-11-30",
			"2026-12-06",
		).goals[0];
	assert.equal(run("over_pace").outcome, "slipped");
	assert.equal(run("over_cap").outcome, "slipped");
	const held = run("on_pace");
	assert.equal(held.outcome, "held");
	assert.equal(held.kind, "limit_month");
	assert.deepEqual((held as { evenPace: unknown }).evenPace, money(15000));
});

test("a daily limit counts the days it held", () => {
	const spends = [0, 500, 1200, 0, 300, 2000];
	const days = spends.map((spent, i) =>
		day(WEEK[i], 60, [limit("day", { cap: 1000, spent })]),
	);
	const s = weeklySummary(days, "2026-11-30", "2026-12-05");
	assert.deepEqual(s.goals[0], {
		kind: "limit_day",
		goalId: GOAL,
		label: "spend less on delivery",
		outcome: "slipped",
		subject: "delivery",
		cap: money(1000),
		daysHeld: 4,
		daysCounted: 6,
	});
});

test("swap statuses map to outcomes", () => {
	const run = (st: "on_track" | "slipping" | "no_data") =>
		weeklySummary(
			weekDays(FULL, { last: [swap(st)] }),
			"2026-11-30",
			"2026-12-06",
		).goals[0];
	assert.equal(run("on_track").outcome, "held");
	assert.equal(run("slipping").outcome, "slipped");
	assert.equal(run("no_data").outcome, "no_data");
	assert.deepEqual(run("on_track"), {
		kind: "swap",
		goalId: GOAL,
		label: "cook more",
		outcome: "held",
		avoid: "takeaway",
		prefer: "groceries",
		avoidCount: 4,
		preferCount: 2,
	});
});

test("a saving goal is no_data", () => {
	const g = weeklySummary(
		weekDays(FULL, { last: [saving] }),
		"2026-11-30",
		"2026-12-06",
	).goals[0];
	assert.equal(g.kind, "save_toward");
	assert.equal(g.outcome, "no_data");
});

test("without purchases every limit is no_data", () => {
	const days = weekDays(FULL, {
		last: [
			limit("week", { cap: 10000, spent: 13500, status: "over_cap" }),
			limit("month", { cap: 40000, spent: 20000, status: "over_pace" }),
			limit("day", { cap: 1000, spent: 5000 }),
		],
	}).map((d) => ({ ...d, purchases: 0 }));
	const s = weeklySummary(days, "2026-11-30", "2026-12-06");
	assert.deepEqual(
		s.goals.map((g) => g.outcome),
		["no_data", "no_data", "no_data"],
	);
});

test("the week starts today", () => {
	const s = weeklySummary(
		[day("2026-11-30", null)],
		"2026-11-30",
		"2026-11-30",
	);
	assert.equal(s.average, null);
	assert.equal(s.bestDay, null);
	assert.equal(s.trend, null);
	assert.equal(s.complete, false);
	assert.equal(s.through, "2026-11-30");
});

test("real engine output: weekly limits agree with the last check-in", () => {
	const { make } = buildPersona();
	const days: WeekDay[] = [];
	for (let d = "2026-11-02"; d <= "2026-11-29"; d = addDays(d, 1))
		days.push({ review: computeDailyReview(make(d)), purchases: 1 });
	const s = weeklySummary(days, "2026-11-23", "2026-12-05");
	assert.equal(s.complete, true);
	const last = days[days.length - 1].review;
	const limits = s.goals.filter((g) => g.kind === "limit_week");
	assert.ok(limits.length > 0);
	for (const g of limits) {
		if (g.kind !== "limit_week") continue;
		const ci = last.goalCheckIns.find(
			(c) => c.type === "limit" && c.goalId === g.goalId,
		);
		assert.ok(ci && ci.type === "limit");
		assert.deepEqual(g.spent, ci.spentSoFar);
		assert.equal(
			g.outcome === "slipped",
			Number(g.spent.amount) > Number(g.cap.amount),
		);
	}
});
