import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal, GoalProgress } from "@moosa/shared";
import {
	adjustLabel,
	limitText,
	saveText,
	trendHeights,
	trendLabel,
	whenLabel,
} from "../lib/goal-card";

const plain = (s: string | null) => s?.replace(/[  ]/g, " ") ?? null;
const HUF = (amount: number) => ({ amount: String(amount), currency: "HUF" });
const ID = "00000000-0000-4000-8000-000000000001";

const delivery: Extract<Goal, { type: "limit" }> = {
	id: ID,
	type: "limit",
	originalWords: "spend less on delivery",
	subject: "delivery",
	cap: HUF(6500),
	period: "week",
};

const progress = (spent: number, todayIndex = 6) =>
	({
		type: "limit",
		id: ID,
		state: spent > 6500 ? "over" : "on_track",
		period: { start: "2026-11-30", end: "2026-12-06", spent: HUF(spent) },
		todayIndex,
		days: 7,
		cap: HUF(6500),
		usual: HUF(7457.5),
		movers: [],
		trend: [
			{ start: "2026-11-02", end: "2026-11-08", spent: HUF(12510) },
			{ start: "2026-11-09", end: "2026-11-15", spent: HUF(0) },
			{ start: "2026-11-16", end: "2026-11-22", spent: HUF(13240) },
			{ start: "2026-11-23", end: "2026-11-29", spent: HUF(4080) },
		],
	}) as Extract<GoalProgress, { type: "limit" }>;

test("an overspent week says how far over, and when it starts fresh", () => {
	const t = limitText(delivery, progress(18100));
	assert.equal(t.label, "Food delivery · this week");
	assert.equal(plain(t.title), "Up to 6 500 Ft a week");
	assert.equal(plain(t.why), "You usually spend about 7 500 Ft a week");
	assert.equal(plain(t.big), "11 600 Ft over");
	assert.equal(plain(t.of), "18 100 Ft of 6 500 Ft");
	assert.equal(t.hint, "A new week starts on Monday.");
	assert.equal(t.fill, 1);
	assert.equal(t.today, 6.5 / 7);
});

test("room left comes with a day's share of it", () => {
	const t = limitText(delivery, progress(2300, 2));
	assert.equal(plain(t.big), "4 200 Ft left");
	// 4 200 over the 5 days left, rounded down to 100.
	assert.equal(plain(t.hint), "About 800 Ft a day keeps you under.");
});

test("#249: a cut says what it is less than", () => {
	const t = limitText(
		{ ...delivery, cap: HUF(35000), usual: HUF(50000), cut: HUF(15000) },
		progress(0),
	);
	assert.equal(plain(t.why), "15 000 Ft less than your usual 50 000 Ft");
});

test("the trend scales to the biggest week or the limit", () => {
	const { bars, cap } = trendHeights(progress(18100));
	assert.equal(bars.length, 5);
	assert.equal(bars[4], 18100 / 18100);
	assert.equal(cap, 6500 / 18100);
	assert.equal(trendLabel("2026-11-02", true), "2 Nov");
	assert.equal(trendLabel("2026-11-09", false), "9");
});

test("a saving goal: progress, what a week needs, and the safe-to-spend link", () => {
	const japan: Extract<Goal, { type: "save_toward" }> = {
		id: ID,
		type: "save_toward",
		originalWords: "Japan trip next summer",
		target: HUF(300000),
		by: "2027-07-01",
	};
	const t = saveText(
		japan,
		{
			type: "save_toward",
			id: ID,
			state: "on_track",
			saved: HUF(70000),
			target: HUF(300000),
			by: "2027-07-01",
			perWeek: HUF(7800),
			perDay: HUF(1450),
		},
		"2026-12-06",
	);
	assert.equal(t.label, "Saving · by 1 July 2027");
	assert.equal(t.title, "Japan trip next summer");
	assert.equal(plain(t.big), "70 000 Ft of 300 000 Ft");
	assert.equal(plain(t.hint), "About 7 800 Ft a week gets you there.");
	assert.equal(
		plain(t.aside),
		"Safe to spend already sets aside 1 450 Ft a day for it.",
	);
	assert.equal(t.untracked, null);
	assert.equal(adjustLabel(japan).startsWith("Goal: Japan trip"), true);
});

test("purchase time reads in Budapest", () => {
	assert.equal(whenLabel("2026-12-03T21:17:00.000Z"), "Thu 22:17");
});
