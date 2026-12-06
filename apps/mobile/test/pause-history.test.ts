import assert from "node:assert/strict";
import { test } from "node:test";
import type { PauseHistoryItem } from "@moosa/shared";
import {
	answeredPauses,
	dayLabel,
	decisionLabel,
	groupByDay,
	pauseCount,
	pauseItems,
	pauseMeta,
	pauseTime,
} from "../lib/pause-history.ts";

function pause(
	id: string,
	createdAt: string,
	reflection: PauseHistoryItem["reflection"],
	total: PauseHistoryItem["total"] = null,
): PauseHistoryItem {
	return {
		checkId: id,
		site: "wolt.com",
		pageTitle: "Checkout",
		items: [{ name: "Pad thai", price: null }],
		total,
		category: "delivery",
		alignment: "off_goal",
		question: "Is this part of your weekly delivery limit?",
		goalWords: null,
		createdAt,
		reflection,
	};
}

const left = (at: string, reason = "I can cook tonight.") => ({
	reason,
	decision: "left" as const,
	createdAt: at,
});
const continued = (at: string) => ({
	reason: "Deadline night, no time to cook.",
	decision: "continued" as const,
	createdAt: at,
});

// 6 Dec 2026, 14:00 in Budapest (UTC+1).
const NOW = new Date("2026-12-06T13:00:00Z");

test("answeredPauses drops unanswered pauses and sorts newest first", () => {
	const items = [
		pause("a", "2026-12-05T10:00:00Z", left("2026-12-05T10:01:00Z")),
		pause("b", "2026-12-06T09:00:00Z", null),
		pause("c", "2026-12-06T12:00:00Z", continued("2026-12-06T12:01:00Z")),
	];
	assert.deepEqual(
		answeredPauses(items).map((p) => p.checkId),
		["c", "a"],
	);
	assert.deepEqual(answeredPauses([]), []);
	assert.deepEqual(
		answeredPauses([pause("x", "2026-12-06T09:00:00Z", null)]),
		[],
	);
});

test("decisionLabel uses the MoosPause words, both neutral", () => {
	assert.equal(decisionLabel("left"), "Left it");
	assert.equal(decisionLabel("continued"), "Went ahead");
	for (const word of ["fail", "bad", "overspent", "warning", "·"]) {
		assert.ok(!decisionLabel("left").toLowerCase().includes(word));
		assert.ok(!decisionLabel("continued").toLowerCase().includes(word));
	}
});

test("dayLabel says today, yesterday, a weekday, or the year when it differs", () => {
	assert.equal(dayLabel("2026-12-06", "2026-12-06"), "Today");
	assert.equal(dayLabel("2026-12-05", "2026-12-06"), "Yesterday");
	assert.equal(dayLabel("2026-12-03", "2026-12-06"), "Thursday 3 December");
	assert.equal(dayLabel("2026-12-31", "2027-01-01"), "Yesterday");
	assert.equal(dayLabel("2026-12-30", "2027-01-01"), "30 December 2026");
	assert.equal(dayLabel("2026-03-01", "2026-12-06"), "Sunday 1 March");
});

test("pauseTime is relative in the first hour, then the clock time", () => {
	assert.equal(pauseTime("2026-12-06T12:59:30Z", NOW), "Just now");
	assert.equal(pauseTime("2026-12-06T13:00:00Z", NOW), "Just now");
	// A clock a little ahead of the server still reads as just now.
	assert.equal(pauseTime("2026-12-06T13:00:20Z", NOW), "Just now");
	assert.equal(pauseTime("2026-12-06T12:59:00Z", NOW), "1 min ago");
	assert.equal(pauseTime("2026-12-06T12:01:00Z", NOW), "59 min ago");
	assert.equal(pauseTime("2026-12-06T12:00:00Z", NOW), "13:00");
	assert.equal(pauseTime("2026-12-05T22:40:00Z", NOW), "23:40");
});

test("pauseMeta adds the basket total when the pause had one", () => {
	const withTotal = pause("a", "2026-12-06T12:00:00Z", null, {
		amount: "4200",
		currency: "HUF",
	});
	assert.equal(pauseMeta(withTotal, NOW), "13:00, 4 200 Ft");
	assert.equal(
		pauseMeta(pause("b", "2026-12-06T12:00:00Z", null), NOW),
		"13:00",
	);
});

test("groupByDay groups by the Budapest day, newest day first", () => {
	const pauses = answeredPauses([
		pause("a", "2026-12-06T12:30:00Z", left("2026-12-06T12:31:00Z")),
		pause("b", "2026-12-06T08:00:00Z", continued("2026-12-06T08:01:00Z")),
		// 23:30 UTC on the 5th is already the 6th in Budapest.
		pause("c", "2026-12-05T23:30:00Z", left("2026-12-05T23:31:00Z")),
		pause("d", "2026-12-05T22:30:00Z", left("2026-12-05T22:31:00Z", "")),
		pause("e", "2026-12-03T10:00:00Z", continued("2026-12-03T10:01:00Z")),
	]);
	const days = groupByDay(pauses, NOW);
	assert.deepEqual(
		days.map((d) => [d.date, d.label, d.pauses.map((p) => p.checkId)]),
		[
			["2026-12-06", "Today", ["a", "b", "c"]],
			["2026-12-05", "Yesterday", ["d"]],
			["2026-12-03", "Thursday 3 December", ["e"]],
		],
	);
	assert.deepEqual(groupByDay([], NOW), []);
});

test("pauseCount says pause or pauses, and marks a floor with a plus", () => {
	assert.deepEqual(pauseCount(1, false), { value: "1", unit: "pause" });
	assert.deepEqual(pauseCount(4, false), { value: "4", unit: "pauses" });
	assert.deepEqual(pauseCount(87, true), { value: "87+", unit: "pauses" });
	assert.deepEqual(pauseCount(1, true), { value: "1+", unit: "pauses" });
});

test("pauseItems lists names with prices, at most three, then a count", () => {
	const base = pause("a", "2026-12-06T12:00:00Z", left("2026-12-06T12:01:00Z"));
	const one = {
		...base,
		items: [
			{
				name: "Vanilla whey protein 1 kg",
				price: { amount: "24.90", currency: "EUR" },
			},
		],
	};
	const shown = pauseItems(one);
	assert.equal(shown.more, 0);
	assert.equal(shown.lines.length, 1);
	assert.equal(shown.lines[0].name, "Vanilla whey protein 1 kg");
	assert.match(shown.lines[0].price ?? "", /24[.,]90/);

	const many = {
		...base,
		items: [
			{ name: "Pad thai", price: null },
			{ name: "  ", price: null },
			{ name: "Spring rolls", price: { amount: "1990", currency: "HUF" } },
			{ name: "Lemonade", price: null },
			{ name: "Mochi", price: null },
			{ name: "Rice", price: null },
		],
	};
	const cut = pauseItems(many);
	assert.deepEqual(
		cut.lines.map((l) => l.name),
		["Pad thai", "Spring rolls", "Lemonade"],
	);
	assert.equal(cut.lines[0].price, null);
	assert.equal(cut.more, 2);

	assert.deepEqual(pauseItems({ ...base, items: [] }), { lines: [], more: 0 });
});
