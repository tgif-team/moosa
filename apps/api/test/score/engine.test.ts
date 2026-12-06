import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyReviewSchema, tierForScore } from "@moosa/shared";
import { savingFor } from "../../src/lib/categorise/savings";
import { nextDue } from "../../src/lib/score/checkin";
import { PAUSE_LEFT_POINTS } from "../../src/lib/score/constants";
import {
	computeDailyReview,
	explainScore,
	LATE_NIGHT_IMPULSE_POINTS,
	NEUTRAL,
	OFF_GOAL_IMPULSE_POINTS,
	RHYTHM_UNDER_CAP,
	type ScoreInput,
	TYPICAL_SCORE,
	WEIGHTS,
} from "../../src/lib/score/index";
import { parsePhrase, phraseMatches } from "../../src/lib/score/match";
import {
	addDays,
	at,
	GOAL_LIMIT,
	GOAL_SWAP,
	input,
	limitGoal,
	makeBuilder,
	steadyHistory,
} from "./helpers";

const D = "2026-11-30"; // a Monday
const HIST_FROM = "2026-10-01";
const GYM = { hoursBooked: 4, workout: true };

/** 60 steady days (coffee 1,000 + lunch 3,000) and then whatever `day` adds on D. */
function scenario(
	day: (add: ReturnType<typeof makeBuilder>["add"]) => void,
	extra: Partial<ScoreInput> = {},
	scale = 1,
) {
	const { b, add } = makeBuilder();
	steadyHistory(add, HIST_FROM, addDays(D, -1), scale);
	day(add);
	return input(b, D, extra);
}

const review = (i: ScoreInput) =>
	dailyReviewSchema.parse(computeDailyReview(i));
const contributor = (i: ScoreInput, key: string) => {
	const c = explainScore(i).raw.contributors.find((x) => x.key === key);
	assert.ok(c);
	return c;
};

const typicalDay = (add: ReturnType<typeof makeBuilder>["add"]) => {
	add(D, "09:00", 1000, "coffee", "Espresso Embassy", null);
	add(D, "12:30", 3000, "restaurant", "BCE Menza", null);
};

test("a typical day lands at 60 (calibration)", () => {
	const r = review(scenario(typicalDay));
	assert.equal(r.stage, "full");
	assert.equal(r.score, TYPICAL_SCORE);
	assert.equal(r.tier?.key, "yellow");
});

test("an aligned day scores above typical and the goals bar leads", () => {
	const r = review(
		scenario((add) => {
			add(D, "09:00", 1000, "coffee", "Espresso Embassy", GYM);
			add(D, "18:30", 3000, "groceries", "Spar", GYM);
		}),
	);
	assert.ok((r.score ?? 0) > TYPICAL_SCORE + 3, `score ${r.score}`);
	const goals = r.contributors.find((c) => c.key === "goals");
	assert.ok((goals?.value ?? 0) > NEUTRAL);
	assert.match(goals?.reason ?? "", /groceries/);
	assert.equal(goals?.transactionIds.length, 1);
});

test("an off-goal day lands in red with the purchase linked", () => {
	let ff = "";
	const r = review(
		scenario((add) => {
			typicalDay(add);
			ff = add(D, "19:00", 4500, "fast_food", "Burger King", GYM);
		}),
	);
	assert.ok((r.score ?? 100) < 40, `score ${r.score}`);
	assert.equal(r.tier?.key, "red");
	const goals = r.contributors.find((c) => c.key === "goals");
	assert.ok((goals?.value ?? 100) < NEUTRAL);
	assert.ok(goals?.transactionIds.includes(ff));
	const choices = r.contributors.find((c) => c.key === "conscious_choices");
	assert.match(choices?.reason ?? "", /against a goal/);
});

test("an empty day is typical, not perfect", () => {
	const r = review(scenario(() => {}));
	assert.equal(r.score, TYPICAL_SCORE);
	assert.ok(r.contributors.every((c) => c.value === null && c.weight === 0));
});

test("spending rhythm dead zone: ±20% is neutral, beyond it moves", () => {
	const noGoals = { goals: [] };
	const rhythm = (amount: number) =>
		contributor(
			scenario(
				(add) => add(D, "12:00", amount, "restaurant", "X", null),
				noGoals,
			),
			"spending_rhythm",
		).value as number;
	assert.equal(rhythm(4000 * 1.2), NEUTRAL);
	assert.equal(rhythm(4000 * 0.8), NEUTRAL);
	assert.equal(rhythm(4000), NEUTRAL);
	assert.ok(rhythm(4000 * 1.25) < NEUTRAL);
	assert.ok(rhythm(4000 * 0.75) > NEUTRAL);
	// Log-ratio above the dead zone: twice the usual is clearly lower, 4x near zero.
	assert.ok(Math.abs(rhythm(8000) - 34.5) < 0.5);
	assert.ok(rhythm(16000) < 2);
});

test("spending less than usual is capped at a little better than usual", () => {
	const noGoals = { goals: [] };
	const rhythm = (amount: number) =>
		contributor(
			scenario((add) => add(D, "12:00", amount, "coffee", "X", null), noGoals),
			"spending_rhythm",
		).value as number;
	assert.equal(rhythm(400), NEUTRAL + RHYTHM_UNDER_CAP);
	assert.equal(rhythm(10), NEUTRAL + RHYTHM_UNDER_CAP);
	const tiny = review(
		scenario((add) => add(D, "12:00", 10, "coffee", "X", null), noGoals),
	);
	assert.ok((tiny.score ?? 100) <= TYPICAL_SCORE + RHYTHM_UNDER_CAP);
	assert.equal(tiny.tier?.key, "yellow");
});

test("a contributor without data is left out and its weight is shared", () => {
	const r = review(scenario(typicalDay));
	const w = Object.fromEntries(r.contributors.map((c) => [c.key, c.weight]));
	const total = WEIGHTS.goals + WEIGHTS.spending_rhythm;
	assert.equal(w.conscious_choices, 0);
	assert.equal(w.day_fit, 0);
	assert.ok(Math.abs(w.goals - WEIGHTS.goals / total) < 0.001);
	assert.ok(
		Math.abs(w.spending_rhythm - WEIGHTS.spending_rhythm / total) < 0.001,
	);
	const sum = r.contributors.reduce((s, c) => s + c.weight, 0);
	assert.ok(Math.abs(sum - 1) < 0.002);
});

test("continuing after a Pause with a reason halves the cost of an off-goal buy", () => {
	let id = "";
	const offGoal = (add: ReturnType<typeof makeBuilder>["add"]) => {
		typicalDay(add);
		id = add(D, "19:00", 4500, "fast_food", "Burger King", GYM);
	};
	const impulse = scenario(offGoal);
	const pausedBase = scenario(offGoal);
	const paused: ScoreInput = {
		...pausedBase,
		reflections: [
			{
				category: "fast_food",
				alignment: "off_goal",
				decision: "continued",
				total: { amount: "4500", currency: "HUF" },
				reason: "Only thing open after training",
				reflectedAt: at(D, "18:58"),
				transactionId: id,
			},
		],
	};
	const ci = contributor(impulse, "conscious_choices").value as number;
	const cp = contributor(paused, "conscious_choices").value as number;
	assert.equal(NEUTRAL - cp, (NEUTRAL - ci) / 2);
	const gi = contributor(impulse, "goals").value as number;
	const gp = contributor(paused, "goals").value as number;
	assert.ok(Math.abs(NEUTRAL - gp - (NEUTRAL - gi) / 2) < 1e-9);
	assert.ok((review(paused).score ?? 0) > (review(impulse).score ?? 0));
});

test("leaving after a Pause is a clear plus", () => {
	const base = scenario(typicalDay);
	const left = review({
		...base,
		reflections: [
			{
				category: "delivery",
				alignment: "off_goal",
				decision: "left",
				total: { amount: "5600", currency: "HUF" },
				reason: "I have pasta at home",
				reflectedAt: at(D, "22:40"),
			},
		],
	});
	const c = left.contributors.find((x) => x.key === "conscious_choices");
	assert.ok((c?.value ?? 0) >= NEUTRAL + 20);
	assert.ok((left.score ?? 0) > (review(base).score ?? 0));
});

const refl = (
	decision: "left" | "continued",
	time: string,
	category = "delivery",
	amount: string | null = "5600",
) => ({
	category,
	alignment: "off_goal" as const,
	decision,
	total: amount ? { amount, currency: "HUF" } : null,
	reason: "test",
	reflectedAt: at(D, time),
});
const choices = (i: ScoreInput) =>
	contributor(i, "conscious_choices").value as number;
const withDelivery =
	(category = "delivery", merchant = "Wolt") =>
	(add: ReturnType<typeof makeBuilder>["add"]) => {
		typicalDay(add);
		add(D, "20:30", 5600, category, merchant, null);
	};

test("left then a matching buy the same day earns no left points", () => {
	const base = scenario(withDelivery());
	const left = { ...base, reflections: [refl("left", "18:00")] };
	assert.ok(choices(left) <= choices(base));
	assert.ok(
		contributor(left, "conscious_choices").reason.includes(
			"Came back for food delivery later",
		) ||
			!contributor(left, "conscious_choices").reason.includes(
				"Left food delivery",
			),
	);
});

test("left then an unrelated buy keeps left points", () => {
	const base = scenario(withDelivery("transport", "Bolt"));
	const left = { ...base, reflections: [refl("left", "18:00")] };
	assert.ok(choices(left) >= NEUTRAL + 20);
});

test("left then continued on the same thing earns no left points", () => {
	const base = scenario(typicalDay);
	const only = { ...base, reflections: [refl("continued", "18:10")] };
	const both = {
		...base,
		reflections: [refl("left", "18:00"), refl("continued", "18:10")],
	};
	assert.equal(choices(both), choices(only));
});

test("leaving twice then buying once keeps one left plus", () => {
	const base = scenario(withDelivery());
	const two = {
		...base,
		reflections: [refl("left", "18:00"), refl("left", "19:00")],
	};
	assert.ok(choices(base) > 20 && choices(base) < 70);
	assert.equal(choices(two) - choices(base), PAUSE_LEFT_POINTS);
});

test("left with no total is never cancelled", () => {
	const base = scenario(withDelivery());
	const left = {
		...base,
		reflections: [refl("left", "18:00", "delivery", null)],
	};
	assert.equal(choices(left) - choices(base), PAUSE_LEFT_POINTS);
});

test("a planned exception day raises expected spend and is not punished", () => {
	const night = (add: ReturnType<typeof makeBuilder>["add"]) => {
		typicalDay(add);
		add(D, "20:00", 5000, "restaurant", "Mazel Tov", null);
		add(D, "23:00", 1000, "other", "Kiosk", null);
	};
	const plain = scenario(night);
	const planned = scenario(night, {
		exceptionDays: [{ date: D, label: "Anna's birthday" }],
	});
	assert.ok((contributor(plain, "spending_rhythm").value as number) < 40);
	assert.equal(contributor(planned, "spending_rhythm").value, NEUTRAL);
	// No late-night penalty on a planned night out.
	assert.equal(contributor(planned, "conscious_choices").value, null);
	assert.ok((review(planned).score ?? 0) > (review(plain).score ?? 0));
	const withAmount = scenario(night, {
		exceptionDays: [{ date: D, label: "Dinner", expectedExtra: 1000 }],
	});
	assert.ok(
		(contributor(withAmount, "spending_rhythm").value as number) < NEUTRAL,
	);
});

test("a late-night don't remember costs the same as a late-night other", () => {
	const night = (category: string) =>
		scenario((add) => {
			typicalDay(add);
			add(D, "23:30", 1000, category, "Kiosk", null);
		});
	const other = night("other");
	const forgot = night("dont_remember");
	assert.equal(
		contributor(forgot, "conscious_choices").value,
		contributor(other, "conscious_choices").value,
	);
	assert.equal(review(forgot).score, review(other).score);
	assert.ok(
		(contributor(other, "conscious_choices").value as number) < NEUTRAL,
	);
});

test("stages: learning for data days 1-7, early 8-27, full from 28", () => {
	const { b, add } = makeBuilder();
	const S = "2026-11-01";
	steadyHistory(add, S, addDays(S, 40));
	const at = (n: number) => review(input(b, addDays(S, n - 1)));
	const day7 = at(7);
	assert.equal(day7.stage, "learning");
	assert.equal(day7.score, null);
	assert.equal(day7.learning.daysCounted, 7);
	assert.match(day7.insight, /day 7 of 7/);
	assert.equal(at(8).stage, "early");
	assert.equal(typeof at(8).score, "number");
	assert.equal(at(27).stage, "early");
	assert.equal(at(28).stage, "full");
});

test("learning also waits for 10 purchases, and missing days do not count", () => {
	const { b, add } = makeBuilder();
	// One coffee every other day: 9 purchases over 17 calendar days.
	for (let i = 0; i < 9; i++)
		add(addDays("2026-11-01", i * 2), "09:00", 1000, "coffee", "X", null);
	const r = review(input(b, "2026-11-17"));
	assert.equal(r.stage, "learning");
	assert.equal(r.learning.daysCounted, 9);
	assert.equal(r.learning.purchasesCounted, 9);
	add("2026-11-18", "09:00", 1000, "coffee", "X", null);
	assert.equal(review(input(b, "2026-11-18")).stage, "early");
});

test("imported history counts: four weeks of bank CSV start at full", () => {
	const { b, add } = makeBuilder();
	steadyHistory(add, "2026-10-20", "2026-11-29");
	for (const t of b.transactions) t.source = "seed";
	add(D, "09:00", 1000, "coffee", "X", null);
	const r = review(input(b, D));
	assert.equal(r.stage, "full");
	assert.equal(typeof r.score, "number");
});

test("calibration: the same day scores lower after the baseline improves", () => {
	const sameDay = (add: ReturnType<typeof makeBuilder>["add"]) => {
		add(D, "09:00", 1000, "coffee", "X", null);
		add(D, "12:30", 3000, "restaurant", "BCE Menza", null);
		add(D, "19:00", 3000, "fast_food", "Burger King", null);
	};
	// Before: fast food most days. After: the user improved and rarely has it.
	const build = (fastFoodEvery: number) => {
		const { b, add } = makeBuilder();
		steadyHistory(add, HIST_FROM, addDays(D, -1));
		let i = 0;
		for (let d = HIST_FROM; d < D; d = addDays(d, 1))
			if (i++ % fastFoodEvery === 0)
				add(d, "19:00", 3000, "fast_food", "Burger King", null);
		sameDay(add);
		return input(b, D);
	};
	const before = review(build(1));
	const after = review(build(7));
	assert.ok(
		(after.score ?? 0) < (before.score ?? 0),
		`after ${after.score} should be below before ${before.score}`,
	);
	// Before, the habit was the typical day, so repeating it is not punished.
	assert.ok((before.score ?? 0) >= TYPICAL_SCORE);
});

test("tier boundaries: 39/40 and 66/67", () => {
	assert.equal(tierForScore(39).key, "red");
	assert.equal(tierForScore(40).key, "yellow");
	assert.equal(tierForScore(66).key, "yellow");
	assert.equal(tierForScore(67).key, "green");
	assert.equal(tierForScore(67).label, "In rhythm");
	assert.equal(tierForScore(39).label, "Off rhythm");
});

test("goal check-in: even pace, yesterday's share and today's room", () => {
	const { b, add } = makeBuilder();
	steadyHistory(add, HIST_FROM, "2026-11-29");
	add("2026-11-30", "19:00", 3000, "fast_food", "Burger King", null);
	add("2026-12-01", "19:00", 4000, "fast_food", "Burger King", null);
	const r = review(input(b, "2026-12-01"));
	const c = r.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(c && c.type === "limit");
	assert.equal(c.periodStart, "2026-11-30");
	assert.equal(c.periodEnd, "2026-12-06");
	assert.equal(c.spentSoFar.amount, "7000");
	assert.equal(c.evenPaceToDate.amount, "4285.71");
	assert.equal(c.yesterday.amount, "4000");
	assert.equal(c.yesterdayShareOfCap, 0.267);
	assert.equal(c.status, "over_pace");
	assert.equal(c.daysLeft, 5); // Wed to Sun
	assert.equal(c.todayRoom.amount, "1600"); // (15,000 − 7,000) / 5
	assert.deepEqual(r.todaysRoom, {
		goalId: GOAL_LIMIT,
		label: "fast food and delivery",
		amount: { amount: "1600", currency: "HUF" },
		daysLeft: 5,
	});
	const swap = r.goalCheckIns.find((x) => x.goalId === GOAL_SWAP);
	assert.equal(swap?.type, "swap");
});

test("today's room is never negative, and resets with a new period", () => {
	const { b, add } = makeBuilder();
	steadyHistory(add, HIST_FROM, "2026-12-06");
	add("2026-12-01", "19:00", 16000, "delivery", "Wolt", null);
	const over = review(input(b, "2026-12-02"));
	const c = over.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(c && c.type === "limit");
	assert.equal(c.status, "over_cap");
	assert.equal(c.todayRoom.amount, "0");
	// Sunday review: today is Monday, a fresh week.
	const sunday = review(input(b, "2026-12-06"));
	const s = sunday.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(s && s.type === "limit");
	assert.equal(s.daysLeft, 7);
	assert.equal(s.todayRoom.amount, "2142.86");
	// Monthly goal on the last day of the month.
	const month = review(
		input(b, "2026-11-30", {
			goals: [
				{
					...limitGoal,
					period: "month",
					cap: { amount: "30000", currency: "HUF" },
				},
			],
		}),
	);
	const m = month.goalCheckIns[0];
	assert.ok(m.type === "limit");
	assert.equal(m.periodStart, "2026-11-01");
	assert.equal(m.daysLeft, 31);
});

test("save-toward goals get a check-in but no daily signal", () => {
	const i = scenario(typicalDay, {
		goals: [
			{
				id: "00000000-0000-4000-9000-000000000009",
				type: "save_toward",
				originalWords: "save for a ski trip",
				target: { amount: "62000", currency: "HUF" },
				by: "2027-01-31",
			},
		],
	});
	const r = review(i);
	const c = r.goalCheckIns[0];
	assert.ok(c.type === "save_toward");
	assert.equal(c.daysLeft, 62); // 1 Dec to 31 Jan
	assert.equal(c.perDayNeeded.amount, "1000");
	assert.equal(r.contributors.find((x) => x.key === "goals")?.value, null);
});

test("saved money sets the save-toward status and never the score", () => {
	const id = "00000000-0000-4000-9000-000000000009";
	const goals = [
		{
			id,
			type: "save_toward" as const,
			originalWords: "save for a ski trip",
			target: { amount: "200000", currency: "HUF" },
			by: "2026-12-31",
		},
	];
	const withSaving = (saved: string) =>
		review(
			scenario(typicalDay, {
				goals,
				saving: { [id]: { saved, from: "2026-11-01" } },
			}),
		);
	const half = (r: ReturnType<typeof review>) => {
		const c = r.goalCheckIns[0];
		assert.ok(c?.type === "save_toward");
		return c;
	};
	const on = half(withSaving("120000.00"));
	assert.equal(on.status, "on_track");
	assert.equal(on.saved?.amount, "120000.00");
	assert.equal(half(withSaving("60000.00")).status, "behind");
	const plain = review(scenario(typicalDay, { goals }));
	assert.equal(half(plain).status, "untracked");
	assert.equal(half(plain).saved, undefined);
	assert.equal(withSaving("120000.00").score, plain.score);
});

test("a period that has not started or ends before it starts stays untracked or safe", () => {
	const id = "00000000-0000-4000-9000-000000000009";
	const goals = [
		{
			id,
			type: "save_toward" as const,
			originalWords: "save for a ski trip",
			target: { amount: "200000", currency: "HUF" },
			by: "2026-12-31",
		},
	];
	const check = (from: string) => {
		const c = review(
			scenario(typicalDay, {
				goals,
				saving: { [id]: { saved: "0.00", from } },
			}),
		).goalCheckIns[0];
		assert.ok(c?.type === "save_toward");
		return c;
	};
	const future = check("2027-01-15");
	assert.equal(future.status, "untracked");
	assert.equal(future.saved, undefined);
	const inverted = check("2027-02-01");
	assert.equal(inverted.status, "untracked");
	const started = check("2026-12-01");
	assert.equal(started.status, "behind");
});

test("#229: a repeating saving goal renews every period", () => {
	const goal = (every: "week" | "month", by: string, n: number) => ({
		id: `00000000-0000-4000-9000-00000000001${n}`,
		type: "save_toward" as const,
		originalWords: "car fund",
		target: { amount: "15000", currency: "HUF" },
		by,
		every,
	});
	const r = review(
		scenario(typicalDay, {
			goals: [goal("week", "2026-11-10", 0), goal("month", "2026-01-31", 1)],
		}),
	);
	const [week, month] = r.goalCheckIns;
	assert.ok(week?.type === "save_toward" && month?.type === "save_toward");
	assert.deepEqual(
		[week.by, week.every, week.daysLeft],
		["2026-12-01", "week", 1],
	);
	assert.deepEqual([month.by, month.daysLeft], ["2026-12-31", 31]);
	assert.equal(nextDue("2026-12-12", undefined, "2027-05-01"), "2026-12-12");
});

test("#229: a repeating goal stops renewing after until", () => {
	assert.equal(
		nextDue("2026-11-10", "week", "2026-12-06", "2026-11-24"),
		"2026-11-24",
	);
	assert.equal(
		nextDue("2026-11-10", "week", "2026-11-12", "2026-11-24"),
		"2026-11-17",
	);
	assert.equal(nextDue("2026-11-10", "week", "2026-12-06"), "2026-12-08");
	assert.equal(
		nextDue("2026-12-12", undefined, "2027-05-01", "2026-12-01"),
		"2026-12-12",
	);
	const [ended] = review(
		scenario(typicalDay, {
			goals: [
				{
					id: "00000000-0000-4000-9000-000000000010",
					type: "save_toward",
					originalWords: "car fund",
					target: { amount: "15000", currency: "HUF" },
					by: "2026-11-10",
					every: "week",
					until: "2026-11-24",
				},
			],
		}),
	).goalCheckIns;
	assert.ok(ended?.type === "save_toward");
	assert.deepEqual(
		[ended.by, ended.until, ended.daysLeft],
		["2026-11-24", "2026-11-24", 0],
	);
});

test("#229: an ended goal keeps its last period's saving and status", () => {
	const goal = {
		id: "00000000-0000-4000-9000-000000000010",
		type: "save_toward" as const,
		originalWords: "car fund",
		target: { amount: "15000", currency: "HUF" },
		by: "2026-11-10",
		every: "week" as const,
		until: "2026-11-24",
	};
	const saving = savingFor(
		[goal],
		{
			moves: [
				{ key: "vault", day: "2026-11-20", cents: 1_500_000, currency: "HUF" },
			],
			goalOf: new Map(),
			startOf: new Map(),
		},
		addDays(D, 1),
	);
	assert.equal(saving[goal.id]?.from, "2026-11-18");
	const [ended] = review(
		scenario(typicalDay, { goals: [goal], saving }),
	).goalCheckIns;
	assert.ok(ended?.type === "save_toward");
	assert.deepEqual(
		[ended.status, ended.saved?.amount, ended.daysLeft],
		["on_track", "15000.00", 0],
	);
});

test("day boundary is Budapest midnight, not UTC", () => {
	const { b, add } = makeBuilder();
	steadyHistory(add, HIST_FROM, "2026-11-29");
	// 23:30 UTC on Sunday 29 Nov is 00:30 on Monday 30 Nov in Budapest.
	const id = add("2026-11-30", "00:30", 5000, "delivery", "Wolt", null);
	assert.equal(b.transactions.at(-1)?.occurredAt, "2026-11-29T23:30:00.000Z");
	const r = review(input(b, D));
	const c = r.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(c && c.type === "limit");
	assert.equal(c.yesterday.amount, "5000");
	assert.deepEqual(c.transactionIds, [id]);
	// And it is an off-goal, late-night impulse on Monday.
	const choices = r.contributors.find((x) => x.key === "conscious_choices");
	assert.equal(
		choices?.value,
		NEUTRAL + OFF_GOAL_IMPULSE_POINTS + LATE_NIGHT_IMPULSE_POINTS,
	);
	const sunday = review(input(b, "2026-11-29"));
	const s = sunday.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(s && s.type === "limit");
	assert.equal(s.spentSoFar.amount, "0");
});

test("deterministic: same input, same output, whatever the input order", () => {
	const i = scenario((add) => {
		typicalDay(add);
		add(D, "19:00", 4500, "fast_food", "Burger King", GYM);
	});
	const a = computeDailyReview(i);
	const b = computeDailyReview(i);
	assert.deepEqual(a, b);
	const shuffled = {
		...i,
		transactions: [...i.transactions].reverse(),
		contexts: [...i.contexts].reverse(),
	};
	assert.deepEqual(computeDailyReview(shuffled), a);
});

test("goal matching: synonyms, merchants and the AI override seam", () => {
	const junk = parsePhrase("junk food and takeaway");
	const tx = (category: string | null, merchant: string) => ({
		id: "00000000-0000-4000-8000-000000000999",
		money: { amount: "1", currency: "HUF" },
		merchantRaw: merchant.toUpperCase(),
		merchantName: merchant,
		category,
		occurredAt: "2026-11-30T12:00:00Z",
		source: "manual" as const,
	});
	assert.equal(phraseMatches(junk, tx("fast_food", "Anything")), true);
	assert.equal(phraseMatches(junk, tx(null, "Wolt")), true);
	assert.equal(phraseMatches(junk, tx(null, "McDonald's")), true);
	assert.equal(phraseMatches(junk, tx("groceries", "Spar")), false);
	assert.equal(
		phraseMatches(parsePhrase("Starbucks"), tx(null, "Starbucks Oktogon")),
		true,
	);

	// "Pho Bistro" is not matched by the rules; the override puts it on the limit.
	let pho = "";
	const base = scenario((add) => {
		typicalDay(add);
		pho = add(D, "19:00", 9000, "restaurant", "Pho Bistro", null);
	});
	const ruled = review(base);
	const rc = ruled.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(rc && rc.type === "limit");
	assert.equal(rc.spentSoFar.amount, "0");
	const ai = review({ ...base, goalMatches: { [pho]: [GOAL_LIMIT] } });
	const ac = ai.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(ac && ac.type === "limit");
	assert.equal(ac.spentSoFar.amount, "9000");
	// An empty override list removes a rule match.
	let bk = "";
	const ff = scenario((add) => {
		bk = add(D, "19:00", 4000, "fast_food", "Burger King", null);
	});
	const none = review({ ...ff, goalMatches: { [bk]: [] } });
	const nc = none.goalCheckIns.find((x) => x.goalId === GOAL_LIMIT);
	assert.ok(nc && nc.type === "limit");
	assert.equal(nc.spentSoFar.amount, "0");
});

test("fixed costs are left out of flexible spending", () => {
	const i = scenario(
		(add) => {
			typicalDay(add);
			add(D, "08:00", 160000, "rent", "Landlord", null);
		},
		{ fixedCosts: { categories: ["Rent"] } },
	);
	assert.equal(contributor(i, "spending_rhythm").value, NEUTRAL);
	assert.equal(review(i).score, TYPICAL_SCORE);
});

test("a limit on a category key reads in words, with the app's amounts (#65)", () => {
	const goal = {
		...limitGoal,
		subject: "fast_food",
		cap: { amount: "8000", currency: "HUF" },
	};
	const i = scenario(
		(add) => {
			typicalDay(add);
			add(D, "19:00", 8480, "fast_food", "Burger King", null);
		},
		{ goals: [goal] },
	);
	const goals = contributor(i, "goals");
	assert.equal(
		goals.reason,
		"Fast food went over this week's limit (8 480 Ft of 8 000 Ft)",
	);
	assert.equal(review(i).todaysRoom?.label, "fast food");
});

test("a quiet day past pace names the weekday, or says today for the current day (#154)", () => {
	const wed = "2026-12-02";
	const { b, add } = makeBuilder();
	steadyHistory(add, HIST_FROM, wed);
	add("2026-11-30", "19:00", 14000, "fast_food", "Burger King", null);
	const reasonFor = (extra: Partial<ScoreInput>) =>
		review(input(b, wed, { goals: [limitGoal], ...extra })).contributors.find(
			(c) => c.key === "goals",
		)?.reason;
	assert.equal(
		reasonFor({}),
		"No fast food and delivery on Wednesday, though this week's limit is still past pace",
	);
	assert.equal(
		reasonFor({ reviewIsToday: false }),
		"No fast food and delivery on Wednesday, though this week's limit is still past pace",
	);
	assert.equal(
		reasonFor({ reviewIsToday: true }),
		"No fast food and delivery today, though this week's limit is still past pace",
	);
});
