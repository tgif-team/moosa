import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
	askAboutSchema,
	dailyReviewSchema,
	goalCheckInSchema,
	purchaseContextResponseSchema,
	scoreContributorDetailSchema,
	tierForScore,
} from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

const ID = "00000000-0000-4000-8000-000000000001";
const huf = (amount: string) => ({ amount, currency: "HUF" });

const limit = {
	type: "limit",
	goalId: ID,
	label: "I waste money on junk food",
	subject: "fast food and delivery",
	period: "week",
	periodStart: "2026-11-30",
	periodEnd: "2026-12-06",
	cap: huf("15000"),
	spentSoFar: huf("7400"),
	evenPaceToDate: huf("8571.43"),
	yesterday: huf("3300"),
	yesterdayShareOfCap: 0.22,
	status: "under_pace",
	todayRoom: huf("2533.33"),
	daysLeft: 3,
	transactionIds: [ID],
};

const review = {
	date: "2026-12-03",
	stage: "full",
	learning: {
		daysCounted: 42,
		daysNeeded: 7,
		purchasesCounted: 120,
		purchasesNeeded: 10,
	},
	score: 58,
	tier: { key: "yellow", label: "Steady" },
	contributors: [
		{
			key: "goals",
			value: 45,
			weight: 0.47,
			reason: "Delivery pushed the weekly junk food limit past pace",
			transactionIds: [ID],
		},
		{
			key: "day_fit",
			value: null,
			weight: 0,
			reason: "Nothing special about the day",
			transactionIds: [],
		},
	],
	insight: "Delivery on a deadline night shaped the day.",
	goalCheckIns: [limit],
	todaysRoom: {
		goalId: ID,
		label: "junk food",
		amount: huf("2533.33"),
		daysLeft: 3,
	},
};

test("dailyReviewSchema accepts a full-stage review", () => {
	assert.equal(ok(dailyReviewSchema, review), true);
});

test("dailyReviewSchema accepts a learning review with no score", () => {
	assert.equal(
		ok(dailyReviewSchema, {
			...review,
			stage: "learning",
			score: null,
			tier: null,
			contributors: [],
			goalCheckIns: [],
			todaysRoom: null,
		}),
		true,
	);
});

test("dailyReviewSchema rejects a score while learning, or none when scored", () => {
	assert.equal(ok(dailyReviewSchema, { ...review, stage: "learning" }), false);
	assert.equal(
		ok(dailyReviewSchema, { ...review, score: null, tier: null }),
		false,
	);
});

test("dailyReviewSchema rejects a tier that does not match the score", () => {
	assert.equal(
		ok(dailyReviewSchema, {
			...review,
			tier: { key: "green", label: "In rhythm" },
		}),
		false,
	);
});

test("tierForScore boundaries: 39/40 and 66/67", () => {
	assert.equal(tierForScore(0).key, "red");
	assert.equal(tierForScore(39).key, "red");
	assert.equal(tierForScore(40).key, "yellow");
	assert.equal(tierForScore(66).key, "yellow");
	assert.equal(tierForScore(67).key, "green");
	assert.equal(tierForScore(100).label, "In rhythm");
});

test("scoreContributorDetailSchema: value nullable, int 0-100, weight 0-1", () => {
	const c = review.contributors[0];
	assert.equal(ok(scoreContributorDetailSchema, { ...c, value: null }), true);
	assert.equal(ok(scoreContributorDetailSchema, { ...c, value: 101 }), false);
	assert.equal(ok(scoreContributorDetailSchema, { ...c, value: 50.5 }), false);
	assert.equal(ok(scoreContributorDetailSchema, { ...c, weight: 1.2 }), false);
	assert.equal(ok(scoreContributorDetailSchema, { ...c, key: "mood" }), false);
});

test("goalCheckInSchema accepts swap and save_toward check-ins", () => {
	assert.equal(ok(goalCheckInSchema, limit), true);
	assert.equal(
		ok(goalCheckInSchema, {
			type: "swap",
			goalId: ID,
			label: "Eat better on gym days",
			avoid: "fast food",
			prefer: "groceries",
			periodStart: "2026-11-30",
			periodEnd: "2026-12-06",
			avoidCount: 1,
			preferCount: 2,
			yesterdayAvoid: 0,
			yesterdayPrefer: 1,
			status: "on_track",
			transactionIds: [],
		}),
		true,
	);
	assert.equal(
		ok(goalCheckInSchema, {
			type: "save_toward",
			goalId: ID,
			label: "Save for a trip",
			target: huf("100000"),
			by: "2027-03-01",
			daysLeft: 88,
			perDayNeeded: huf("1136.36"),
			status: "untracked",
		}),
		true,
	);
	assert.equal(ok(goalCheckInSchema, { ...limit, status: "fine" }), false);
});

test("dailyReviewSchema converts to JSON schema without throwing", () => {
	assert.doesNotThrow(() => z.toJSONSchema(dailyReviewSchema));
});

test("#102: askAbout takes both reasons (optional for older payloads); the context answer carries its day", () => {
	const ask = {
		transactionId: ID,
		merchant: "Burger King",
		amount: huf("3900"),
		reason: "off_goal",
	};
	assert.ok(ok(askAboutSchema, ask), "reasons is optional");
	assert.ok(
		ok(askAboutSchema, { ...ask, reasons: ["off_goal", "late_night"] }),
	);
	assert.ok(!ok(askAboutSchema, { ...ask, reasons: [] }));
	assert.ok(!ok(askAboutSchema, { ...ask, reasons: ["rough"] }));
	const day = {
		context: null,
		date: "2026-12-04",
		score: 37,
		tier: tierForScore(37),
		provisional: true,
		askAbout: [ask],
		askLeft: 1,
		askTotal: 3,
	};
	assert.ok(ok(purchaseContextResponseSchema, day));
	assert.ok(!ok(purchaseContextResponseSchema, { ...day, askTotal: 4 }));
	assert.ok(!ok(purchaseContextResponseSchema, { ...day, askLeft: -1 }));
	const { askLeft: _, ...old } = day;
	assert.ok(!ok(purchaseContextResponseSchema, old), "askLeft is required");
});
