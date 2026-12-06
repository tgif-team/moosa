import assert from "node:assert/strict";
import { test } from "node:test";
import { knowsResponseSchema } from "@moosa/shared";
import type { Added } from "../../src/lib/days/added";
import { buildKnows, daysLines, type KnowsInput } from "../../src/lib/knows";

const TODAY = "2026-12-06";
const at = (date: string, time = "07:00") =>
	new Date(`${date}T${time}:00+01:00`);

const added: Added = {
	events: [
		{ title: "Gym", startsAt: at("2026-12-02") },
		{ title: "gym!", startsAt: at("2026-12-04") },
		{ title: "Gym", startsAt: at("2026-12-05") },
		{ title: "Gym", startsAt: at("2026-11-20") },
		{ title: "Book club", startsAt: at("2026-12-01") },
		{ title: "Old thing", startsAt: at("2026-10-01") },
	],
	purchases: [
		{
			what: "Shake",
			amount: 1500,
			currency: "HUF",
			occurredAt: at("2026-12-05"),
			category: null,
		},
		{
			what: "Coffee",
			amount: 900,
			currency: "HUF",
			occurredAt: at("2026-11-20"),
			category: null,
		},
	],
	told: [
		{ date: "2026-12-05", words: "Gym then a shake" },
		{ date: "2026-12-04", words: "Long day at uni" },
	],
};

test("lines from what the user added in Your days", () => {
	const lines = daysLines(TODAY, added);
	assert.deepEqual(
		lines.map((l) => l.text),
		[
			"You added “Gym” 3 times this week. It wasn't in your calendar.",
			"You added 2 purchases by hand in the last 30 days, 2 400 Ft in all.",
			"You told Moosa: “Gym then a shake”",
			"You told Moosa: “Long day at uni”",
		],
	);
	assert.equal(lines[0]?.evidence, "4 times in the last 30 days");
	assert.equal(lines[1]?.evidence, "1 this week, latest: Shake, Coffee");
	assert.equal(lines[2]?.evidence, "5 Dec");
	assert.ok(
		lines.every(
			(l) => l.kind === "days" && l.source === "What you added in Your days.",
		),
	);
});

test("the days kind fits the shared schema; nothing added means no line", () => {
	const empty: KnowsInput = {
		habits: [],
		patterns: [],
		answers: [],
		pauses: [],
		summary: null,
		people: [],
		budget: null,
		groups: [],
		pairs: [],
		days: { today: TODAY, added },
	};
	knowsResponseSchema.parse(buildKnows(empty));
	assert.equal(
		buildKnows({
			...empty,
			days: { today: TODAY, added: { events: [], purchases: [], told: [] } },
		}).lines.length,
		0,
	);
	assert.equal(buildKnows({ ...empty, days: null }).lines.length, 0);
});
