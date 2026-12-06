// Purchase context (#65): what each answer does to the score, and which
// purchases "Before your score settles" asks about. Pure engine tests.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	dailyReviewSchema,
	PURCHASE_CONTEXT_KINDS,
	type PurchaseContextKind,
} from "@moosa/shared";
import {
	askAboutFor,
	computeDailyReview,
	explainScore,
	LATE_NIGHT_IMPULSE_POINTS,
	NEUTRAL,
	OFF_GOAL_IMPULSE_POINTS,
	PLANNED_PURCHASE_POINTS,
	ROUGH_DAY_PENALTY_FACTOR,
	type ScoreInput,
} from "../../src/lib/score/index";
import { addDays, input, makeBuilder, steadyHistory } from "./helpers";

const D = "2026-11-30"; // a Monday
const GYM = { hoursBooked: 4, workout: true };

type Add = ReturnType<typeof makeBuilder>["add"];

function scenario(day: (add: Add) => void) {
	const { b, add } = makeBuilder();
	steadyHistory(add, "2026-10-01", addDays(D, -1));
	day(add);
	return input(b, D);
}

const choices = (i: ScoreInput) =>
	explainScore(i).raw.contributors.find((c) => c.key === "conscious_choices")
		?.value ?? null;
const goals = (i: ScoreInput) =>
	explainScore(i).raw.contributors.find((c) => c.key === "goals")?.value ??
	null;
const score = (i: ScoreInput) =>
	dailyReviewSchema.parse(computeDailyReview(i)).score ?? 0;
const said = (
	i: ScoreInput,
	answers: Record<string, PurchaseContextKind>,
): ScoreInput => ({ ...i, purchaseContext: answers });

/** A gym day with one late-night burger: off-goal (swap goal) and late-night. */
function lateBurger() {
	let id = "";
	const i = scenario((add) => {
		add(D, "09:00", 1000, "coffee", "Espresso Embassy", GYM);
		id = add(D, "23:10", 4500, "fast_food", "Burger King", GYM);
	});
	return { i, id };
}

test("points per kind: planned, needed and treat lift the costs and add +6; rough day halves; impulse changes nothing", () => {
	const { i, id } = lateBurger();
	const none = NEUTRAL + OFF_GOAL_IMPULSE_POINTS + LATE_NIGHT_IMPULSE_POINTS;
	assert.equal(choices(i), none);
	for (const kind of ["planned", "needed", "treat"] as const)
		assert.equal(
			choices(said(i, { [id]: kind })),
			NEUTRAL + PLANNED_PURCHASE_POINTS,
			kind,
		);
	assert.equal(
		choices(said(i, { [id]: "rough_day" })),
		NEUTRAL +
			(OFF_GOAL_IMPULSE_POINTS + LATE_NIGHT_IMPULSE_POINTS) *
				ROUGH_DAY_PENALTY_FACTOR,
	);
	assert.equal(choices(said(i, { [id]: "impulse" })), none);
	assert.equal(score(said(i, { [id]: "impulse" })), score(i));
});

test("planned-like answers count as conscious on the goal; rough day and impulse do not", () => {
	const { i, id } = lateBurger();
	const base = goals(i) as number;
	assert.ok(base < NEUTRAL);
	assert.ok((goals(said(i, { [id]: "planned" })) as number) > base);
	assert.equal(
		goals(said(i, { [id]: "treat" })),
		goals(said(i, { [id]: "planned" })),
	);
	assert.equal(goals(said(i, { [id]: "rough_day" })), base);
	assert.equal(goals(said(i, { [id]: "impulse" })), base);
	const s = score(i);
	const rough = score(said(i, { [id]: "rough_day" }));
	const planned = score(said(i, { [id]: "planned" }));
	assert.ok(s < rough && rough < planned, `${s} < ${rough} < ${planned}`);
});

test("context never adds a cost: answers on a purchase with none leave it alone (except planned's +6)", () => {
	let id = "";
	const i = scenario((add) => {
		id = add(D, "12:30", 3000, "restaurant", "BCE Menza", null);
	});
	assert.equal(choices(i), null);
	assert.equal(choices(said(i, { [id]: "rough_day" })), null);
	assert.equal(choices(said(i, { [id]: "impulse" })), null);
	assert.equal(
		choices(said(i, { [id]: "needed" })),
		NEUTRAL + PLANNED_PURCHASE_POINTS,
	);
});

test("every mix of answers stays between no answers and all answered as planned", () => {
	const ids: string[] = [];
	const i = scenario((add) => {
		ids.push(add(D, "23:00", 4000, "fast_food", "Burger King", GYM));
		ids.push(add(D, "23:30", 2500, "delivery", "Wolt", GYM));
		ids.push(add(D, "12:30", 3000, "restaurant", "BCE Menza", GYM));
	});
	const floor = choices(i) as number;
	const kinds = [undefined, ...PURCHASE_CONTEXT_KINDS];
	for (const a of kinds)
		for (const b of kinds)
			for (const c of kinds) {
				const answers: Record<string, PurchaseContextKind> = {};
				[a, b, c].forEach((k, n) => {
					if (k) answers[ids[n]] = k;
				});
				const ceilingAnswers = Object.fromEntries(
					Object.keys(answers).map((id) => [id, "planned" as const]),
				);
				const v = choices(said(i, answers));
				const ceiling = choices(said(i, ceilingAnswers));
				assert.ok(v !== null && ceiling !== null);
				assert.ok(v >= floor, `soften only: ${v} >= ${floor}`);
				assert.ok(v <= ceiling, `capped: ${v} <= ${ceiling}`);
				assert.ok(score(said(i, answers)) >= score(i));
			}
});

test("ask about: the costliest penalised purchases first, at most 3 in all, skipping answered and paused ones", () => {
	const ids: Record<string, string> = {};
	const i = scenario((add) => {
		ids.lunch = add(D, "12:30", 3000, "restaurant", "BCE Menza", GYM);
		ids.offGoal = add(D, "19:00", 4500, "fast_food", "McDonald's", GYM);
		ids.both = add(D, "23:10", 3900, "fast_food", "Burger King", GYM);
		ids.night1 = add(D, "22:30", 2000, "shopping", "Amazon", GYM);
		ids.night2 = add(D, "23:50", 2600, "entertainment", "Steam", GYM);
	});
	const asked = askAboutFor(i);
	assert.deepEqual(
		asked.map((a) => a.transactionId),
		[ids.both, ids.offGoal, ids.night2],
		"28 points, then 16, then 12 (larger amount first)",
	);
	assert.deepEqual(asked[0], {
		transactionId: ids.both,
		merchant: "Burger King",
		amount: { amount: "3900", currency: "HUF" },
		reason: "off_goal",
		reasons: ["off_goal", "late_night"],
	});
	assert.equal(asked[2].reason, "late_night");
	assert.deepEqual(asked[2].reasons, ["late_night"]);
	assert.deepEqual(asked[1].reasons, ["off_goal"]);
	// Answered (with a kind, or a note only) and paused purchases are not
	// asked again, and never replaced: three in all (#102).
	const answered = askAboutFor(
		said(i, { [ids.both]: "rough_day" }),
		new Set([ids.offGoal]),
	);
	assert.deepEqual(
		answered.map((a) => a.transactionId),
		[ids.night2],
	);
	const paused = askAboutFor({
		...i,
		reflections: [
			{
				category: "fast_food",
				alignment: "off_goal",
				decision: "continued",
				total: { amount: "3900", currency: "HUF" },
				reason: "Long day",
				reflectedAt: "2026-11-30T22:05:00Z",
				transactionId: ids.both,
			},
		],
	});
	assert.ok(!paused.some((a) => a.transactionId === ids.both));
});

test("a fine pattern's purchase scores as a treat and says why", () => {
	const { i, id } = lateBurger();
	const fine = {
		...said(i, { [id]: "treat" }),
		fineLabels: { [id]: "gym days" },
	};
	assert.equal(choices(fine), choices(said(i, { [id]: "treat" })));
	const reason =
		explainScore(fine).raw.contributors.find(
			(c) => c.key === "conscious_choices",
		)?.reason ?? "";
	assert.match(
		reason,
		/^Fine for you \(gym days\): fast food at Burger King \(4 500 Ft\)/,
	);
	assert.deepEqual(askAboutFor(fine), []);
});
