// The demo persona's #145 story, the way the API reads it without
// DECISION_API_KEY (the rule estimate decides hard days): yesterday stays
// red with the delivery reason, and the demanding Monday is softened.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGymMembership, buildPersona } from "@moosa/db";
import { detectHardDayPatterns } from "../../src/lib/patterns/care";
import {
	decideHardDays,
	type StoredHardDay,
} from "../../src/lib/review/hard-day";
import {
	buildWindow,
	type RawWindow,
	scoreInputFor,
} from "../../src/lib/review/load";
import { computeDailyReview } from "../../src/lib/score/index";

// Sunday 6 December 2026, the demo day.
const NOW = new Date("2026-12-06T10:00:00+01:00");

function personaRaw(): RawWindow {
	const persona = buildPersona(NOW);
	return {
		transactions: [...persona.transactions, ...buildGymMembership(NOW)].map(
			({ money, ...t }) => ({
				...t,
				amount: money.amount,
				currency: money.currency,
				occurredAt: new Date(t.occurredAt),
			}),
		),
		events: persona.calendarEvents.map((e) => ({
			...e,
			startsAt: new Date(e.startsAt),
			endsAt: new Date(e.endsAt),
		})),
		workouts: persona.workouts.map((w) => ({
			startedAt: new Date(w.startedAt),
		})),
		goals: [{ ...persona.goal, id: "00000000-0000-4000-9000-00000000000b" }],
		reflections: [],
	};
}

async function review(date: string) {
	const raw = personaRaw();
	const w = buildWindow(raw, date, date);
	const rows: StoredHardDay[] = [];
	const hardDays = await decideHardDays(
		"persona",
		w,
		{ aiUsesCalendar: false, aiUsesPurchaseDetails: false } as never,
		{
			store: {
				decisions: async () => rows,
				save: async (_, r) => {
					rows.push(...r);
				},
			},
		},
	);
	const hardDayHabits = detectHardDayPatterns(raw, NOW);
	return computeDailyReview(
		scoreInputFor({ ...w, hardDays, hardDayHabits }, date),
	);
}

const reasonOf = (r: Awaited<ReturnType<typeof review>>, key: string) =>
	r.contributors.find((c) => c.key === key)?.reason ?? "";

test("demo: yesterday (Sat 5 Dec) is red, with the delivery over the weekly limit", async () => {
	const r = await review("2026-12-05");
	// 34 since #272 moved the one non-fast-food Tuesday to the oldest week;
	// 32 since #240 sized her delivery limit from her usual (6 500 Ft a week).
	assert.equal(r.score, 32);
	assert.equal(r.tier?.key, "red");
	assert.match(
		reasonOf(r, "goals"),
		/^Food delivery went over this week's limit/,
	);
	// The deadline's delivery belongs to a deadline habit: not softened.
	assert.doesNotMatch(reasonOf(r, "conscious_choices"), /softened/);
});

test("demo: the demanding Monday (30 Nov) softens the delivery after it", async () => {
	const r = await review("2026-11-30");
	assert.equal(
		reasonOf(r, "conscious_choices"),
		"Unplanned food delivery at Foodora (4 600 Ft) against a goal, softened for a demanding day: Booked until 19:30, 6½ hours later than you usually finish; 8 hours booked, more than on 4 of your last 4 Mondays (usually 3 hours)",
	);
});
