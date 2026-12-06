import assert from "node:assert/strict";
import { test } from "node:test";
import type {
	Goal,
	ImpulseRow,
	PeriodCategory,
	PeriodSummary,
} from "@moosa/shared";
import { computePeriod } from "../../src/lib/period/compute";
import { pickInsight } from "../../src/lib/period/insight";

const money = (n: number) => ({ amount: n.toFixed(2), currency: "HUF" });

const base = (unit: PeriodSummary["unit"] = "week"): PeriodSummary =>
	computePeriod({
		from: "2026-11-30",
		to: "2026-12-06",
		through: "2026-12-06",
		unit,
		dataStart: null,
		txs: [],
		ins: [],
		said: new Map(),
		looks: new Map(),
		days: new Map(),
	});

const cat = (
	category: string,
	spent: number,
	median: number | null,
	status: PeriodCategory["status"],
): PeriodCategory => ({
	category,
	label: category === "food_delivery" ? "Food delivery" : category,
	spent: money(spent),
	share: 0.5,
	count: 3,
	usual:
		median === null
			? null
			: {
					low: money(median / 2),
					median: money(median),
					high: money(median * 2),
				},
	status,
});

const withCats = (
	categories: PeriodCategory[],
	unit: PeriodSummary["unit"] = "week",
): PeriodSummary => ({ ...base(unit), categories });

const limitGoal = (subject: string): Goal => ({
	id: "00000000-0000-4000-8000-000000000001",
	type: "limit",
	originalWords: "less",
	subject,
	cap: money(10000),
	period: "week",
});

const impulse = (n: number): PeriodSummary["impulse"] => ({
	total: money(4500),
	unanswered: 0,
	rows: Array.from({ length: n }, () => ({}) as ImpulseRow),
});

test("a category far above its usual gets a limit at the usual rounded up", () => {
	const p = withCats([cat("food_delivery", 12000, 7200, "above")]);
	const r = pickInsight(p, []);
	assert.deepEqual(r.action, {
		kind: "limit",
		category: "food_delivery",
		label: "Food delivery",
		cap: money(8000),
		period: "week",
	});
	// The headline is about something else here, so the sentence is the limit's own.
	assert.equal(
		r.text,
		"Food delivery came to 12 000 Ft, 4 800 Ft more than usual.",
	);
});

test("the headline is kept when it is about the same category", () => {
	const p = withCats([cat("food_delivery", 12000, 7200, "above")]);
	const headline = "Food delivery ran 4 800 Ft past your usual.";
	const r = pickInsight({ ...p, why: { ...p.why, headline } }, []);
	assert.equal(r.text, headline);
});

test("a limit already on the biggest overshoot: the limit goes to the next one, and the sentence follows", () => {
	const r = pickInsight(
		withCats([
			cat("food_delivery", 22180, 7410, "above"),
			cat("bars", 17780, 7680, "above"),
		]),
		[limitGoal("food_delivery")],
	);
	assert.equal(r.action?.kind, "limit");
	assert.equal((r.action as { category: string }).category, "bars");
	assert.match(r.text, /^bars came to 17 780 Ft/);
});

test("a median already on a thousand stays as it is", () => {
	const r = pickInsight(
		withCats([cat("food_delivery", 12000, 7000, "above")]),
		[],
	);
	assert.deepEqual((r.action as { cap: unknown }).cap, money(7000));
});

test("month and custom periods get a monthly limit", () => {
	for (const unit of ["month", "custom"] as const) {
		const r = pickInsight(
			withCats([cat("food_delivery", 30000, 20000, "above")], unit),
			[],
		);
		assert.equal((r.action as { period: string }).period, "month", unit);
	}
});

test("the largest overshoot wins", () => {
	const r = pickInsight(
		withCats([
			cat("coffee", 6000, 3000, "above"),
			cat("food_delivery", 20000, 10000, "above"),
		]),
		[],
	);
	assert.equal((r.action as { category: string }).category, "food_delivery");
});

test("with a limit goal on it, the insight opens the category instead", () => {
	const r = pickInsight(
		withCats([cat("food_delivery", 12000, 7200, "above")]),
		[limitGoal("food_delivery")],
	);
	assert.deepEqual(r.action, {
		kind: "panel",
		panel: "where",
		category: "food_delivery",
	});
});

test("a limit goal on another category does not count", () => {
	const r = pickInsight(
		withCats([cat("food_delivery", 12000, 7200, "above")]),
		[limitGoal("coffee")],
	);
	assert.equal(r.action?.kind, "limit");
});

test("under the threshold it is not a limit", () => {
	// 1 900 over: below the 2 000 floor.
	const small = pickInsight(
		withCats([cat("food_delivery", 9900, 8000, "above")]),
		[],
	);
	assert.notEqual(small.action?.kind, "limit");
	// 3 000 over a 30 000 usual: above 2 000 but below 15 % (4 500).
	const share = pickInsight(
		withCats([cat("food_delivery", 33000, 30000, "above")]),
		[],
	);
	assert.notEqual(share.action?.kind, "limit");
	// Exactly at the thresholds counts: 2 000 floor, and 15 % of the median.
	const floor = pickInsight(
		withCats([cat("food_delivery", 12000, 10000, "above")]),
		[],
	);
	assert.equal(floor.action?.kind, "limit");
	const edge = pickInsight(
		withCats([cat("food_delivery", 34500, 30000, "above")]),
		[],
	);
	assert.equal(edge.action?.kind, "limit");
});

test("only categories marked above count", () => {
	const r = pickInsight(
		withCats([cat("food_delivery", 20000, 5000, "within")]),
		[],
	);
	assert.notEqual(r.action?.kind, "limit");
});

test("a day never suggests a limit", () => {
	const r = pickInsight(
		withCats([cat("food_delivery", 12000, 2000, "above")], "day"),
		[],
	);
	assert.deepEqual(r.action, {
		kind: "panel",
		panel: "where",
		category: "food_delivery",
	});
});

test("two or more unplanned buys filter to them, with the count", () => {
	const p = {
		...withCats([cat("coffee", 3000, null, null)]),
		impulse: impulse(3),
	};
	const r = pickInsight(p, []);
	assert.deepEqual(r.action, { kind: "filter", filter: "unplanned", count: 3 });
	assert.match(r.text, /^3 unplanned buys came to /);
	// One is not enough.
	assert.notEqual(
		pickInsight({ ...p, impulse: impulse(1) }, []).action?.kind,
		"filter",
	);
});

test("a limit beats unplanned buys", () => {
	const p = {
		...withCats([cat("food_delivery", 12000, 7200, "above")]),
		impulse: impulse(4),
	};
	assert.equal(pickInsight(p, []).action?.kind, "limit");
});

test("money lost to friends opens the friends panel", () => {
	const p: PeriodSummary = {
		...withCats([cat("coffee", 3000, null, null)]),
		friends: {
			sent: money(5000),
			back: money(1000),
			net: { ...money(4000), sign: "down" },
			people: [],
		},
	};
	const r = pickInsight(p, []);
	assert.deepEqual(r.action, {
		kind: "panel",
		panel: "friends",
		category: null,
	});
	// Under 2 000 down: falls through to where.
	const small = pickInsight(
		{ ...p, friends: { ...p.friends, net: { ...money(1500), sign: "down" } } },
		[],
	);
	assert.deepEqual(small.action, {
		kind: "panel",
		panel: "where",
		category: "coffee",
	});
	// Up or same never counts.
	const up = pickInsight(
		{ ...p, friends: { ...p.friends, net: { ...money(4000), sign: "up" } } },
		[],
	);
	assert.equal(up.action?.kind === "panel" && up.action.panel, "where");
});

test("otherwise it opens where the money went, on the top category", () => {
	const r = pickInsight(
		withCats([
			cat("groceries", 9000, null, null),
			cat("coffee", 3000, null, null),
		]),
		[],
	);
	assert.deepEqual(r.action, {
		kind: "panel",
		panel: "where",
		category: "groceries",
	});
	assert.equal(r.text, r.focus);
});

test("no categories means no action", () => {
	const r = pickInsight(base(), []);
	assert.equal(r.action, null);
	assert.equal(r.text, base().why.headline);
});
