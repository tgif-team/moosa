import assert from "node:assert/strict";
import { test } from "node:test";
import {
	categoryWords,
	type GoalCheckIn,
	type ScoreContributorDetail,
} from "@moosa/shared";
import { reviewedPurchases } from "../../src/lib/score/index";
import {
	type InsightDay,
	merchantWords,
	type NamedPurchase,
	placeholderInsight,
} from "../../src/lib/score/insight";
import { GOAL_LIMIT, GOAL_SWAP, input, makeBuilder } from "./helpers";

const buy = (
	id: string,
	name: string,
	amount: number,
	night = false,
): NamedPurchase => ({ id, name, amount, category: null, night });

const day = (
	purchases: NamedPurchase[] = [],
	checkIns: GoalCheckIn[] = [],
): InsightDay => ({ currency: "HUF", purchases, checkIns });

const limit = (subject: string, room: number): GoalCheckIn => ({
	type: "limit",
	goalId: GOAL_LIMIT,
	label: `spend less on ${subject}`,
	subject,
	period: "week",
	periodStart: "2026-11-30",
	periodEnd: "2026-12-06",
	cap: { amount: "10000", currency: "HUF" },
	spentSoFar: { amount: "6000", currency: "HUF" },
	evenPaceToDate: { amount: "5000", currency: "HUF" },
	yesterday: { amount: "0", currency: "HUF" },
	yesterdayShareOfCap: 0,
	status: "over_pace",
	todayRoom: { amount: String(room), currency: "HUF" },
	daysLeft: 3,
	transactionIds: [],
});

const swap: GoalCheckIn = {
	type: "swap",
	goalId: GOAL_SWAP,
	label: "eat better",
	avoid: "fast food",
	prefer: "groceries",
	periodStart: "2026-11-30",
	periodEnd: "2026-12-06",
	avoidCount: 2,
	preferCount: 0,
	yesterdayAvoid: 1,
	yesterdayPrefer: 0,
	status: "slipping",
	transactionIds: [],
};

const pull = (
	key: ScoreContributorDetail["key"],
	ids: string[],
): ScoreContributorDetail => ({
	key,
	value: 20,
	weight: 0.4,
	reason: "Something pulled the day down",
	transactionIds: ids,
});

test("one purchase and no goals: a quiet day naming it, no step", () => {
	assert.equal(
		placeholderInsight([], day([buy("a", "Lidl", 2400)])),
		"A quiet day: just Lidl, 2 400 Ft.",
	);
});

test("no purchases: a quiet day with no everyday spending", () => {
	assert.equal(
		placeholderInsight([], day()),
		"A quiet day with no everyday spending.",
	);
});

test("a limit goal over pace gives a step with what stays on pace", () => {
	const text = placeholderInsight(
		[],
		day([buy("a", "Wolt", 3000)], [limit("delivery", 1500)]),
	);
	assert.match(
		text,
		new RegExp(
			`Try tomorrow: keep ${categoryWords("delivery")} under 1 500 Ft and the week stays on pace\\.$`,
		),
	);
});

test("a limit goal on 'other' with nothing left: no step, never the word other", () => {
	const text = placeholderInsight(
		[],
		day([buy("a", "Lidl", 2400)], [limit("other", 0)]),
	);
	assert.ok(!text.includes("Try tomorrow"), text);
	assert.ok(!/\bother\b/i.test(text), text);
});

test("a swap goal gives a when-it-comes-up step", () => {
	assert.match(
		placeholderInsight([], day([buy("a", "Lidl", 2400)], [swap])),
		/Try tomorrow: when fast food comes up, go for groceries\.$/,
	);
});

test("a late-night impulse pull says decide before 22:00 and names the shop", () => {
	const text = placeholderInsight(
		[pull("conscious_choices", ["n"])],
		day([buy("n", "McDonald's", 4000, true), buy("m", "Lidl", 1000)]),
	);
	assert.match(text, /Try tomorrow: .*McDonald's.* decide before 22:00\./);
});

test("merchantWords drops digit words and prefers merchantName", () => {
	assert.equal(
		merchantWords({ merchantName: null, merchantRaw: "BK 0423 BUDAPEST" }),
		"BK BUDAPEST",
	);
	assert.equal(
		merchantWords({ merchantName: "Burger King", merchantRaw: "BK 0423" }),
		"Burger King",
	);
});

test("reviewedPurchases: at most three, biggest first, names only", () => {
	const { b, add } = makeBuilder();
	const D = "2026-11-30";
	add(D, "09:00", 900, "coffee", "Espresso Embassy", null);
	add(D, "12:30", 3200, "restaurant", "BCE Menza", null);
	add(D, "19:00", 4500, "fast_food", "Burger King", null);
	add(D, "23:30", 2100, "fast_food", "Night Kebab", null);
	const got = reviewedPurchases(input(b, D, { goals: [] }));
	assert.equal(got.length, 3);
	assert.deepEqual(
		got.map((x) => x.merchant),
		["Burger King", "BCE Menza", "Night Kebab"],
	);
	assert.equal(got[2].lateNight, true);
	for (const x of got)
		assert.deepEqual(Object.keys(x).sort(), [
			"category",
			"lateNight",
			"merchant",
		]);
});
