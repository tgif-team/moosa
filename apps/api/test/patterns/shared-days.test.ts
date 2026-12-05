// The nudge (#57) and the Patterns screen (#67) look at the same past days.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "@moosa/db";
import { fineOrNone, summarizeNow } from "../../src/lib/moosa/now";
import { composeNudge } from "../../src/lib/moosa/nudge";
import { nudgeGate } from "../../src/lib/moosa/rules";
import { detectPatterns } from "../../src/lib/patterns/detect";
import { similarDates } from "../../src/lib/patterns/similar";

// A past Tuesday, 17:15, on the persona seeded the Saturday after.
const AT = new Date("2026-12-01T17:15:00+01:00");

function persona() {
	const p = buildPersona(new Date("2026-12-05T10:00:00+01:00"));
	return {
		transactions: p.transactions.map(({ money, ...t }) => ({
			...t,
			amount: money.amount,
			currency: money.currency,
			occurredAt: new Date(t.occurredAt),
			fixedCost: false,
		})),
		events: p.calendarEvents.map((e) => ({
			...e,
			startsAt: new Date(e.startsAt),
			endsAt: new Date(e.endsAt),
		})),
		workouts: p.workouts.map((w) => ({ startedAt: new Date(w.startedAt) })),
	};
}

const nowAt = (data = persona()) =>
	summarizeNow({ ...data, goals: [], nudgesToday: 0 }, AT);

test("the nudge and the screen give the same count", () => {
	const data = persona();
	const nudge = nowAt(data).similar;
	const screen = detectPatterns(
		{ ...data, goals: [], reflections: [] },
		AT,
	).patterns.find((p) => p.key === "long_weekday:tue:fast_food");
	assert.ok(screen);
	assert.equal(nudge.outcome, "fast_food");
	assert.deepEqual([screen.matched, screen.of], [nudge.matched, nudge.of]);
	assert.deepEqual([nudge.matched, nudge.of], [4, 5]);
});

test("a day with nothing on record is not a similar day", () => {
	const event = {
		kind: "class" as const,
		startsAt: new Date("2026-11-24T10:00:00+01:00"),
		endsAt: new Date("2026-11-24T11:00:00+01:00"),
	};
	const buy = { occurredAt: new Date("2026-11-10T10:00:00+01:00") };
	assert.deepEqual(
		similarDates({
			transactions: [buy],
			events: [
				event,
				{ ...event, kind: "all_day", startsAt: new Date("2026-11-17T10:00Z") },
			],
			today: "2026-12-01",
			weekday: 2,
			longDay: false,
		}),
		["2026-11-24", "2026-11-10"],
	);
});

test("date-only purchases never count toward a nudge's time window", () => {
	const data = persona();
	const got = nowAt({
		...data,
		transactions: data.transactions.map((t) => ({ ...t, dateOnly: true })),
	}).similar;
	assert.deepEqual([got.matched, got.outcome, got.label], [0, null, null]);
	// The days themselves are still counted.
	assert.equal(got.of, 5);
});

const goal = { id: "g", type: "save_toward" as const, words: "save more" };

test("a category marked fine is never nudged about", async () => {
	const now = { ...nowAt(), goals: [goal] };
	assert.deepEqual(nudgeGate(now), { ok: true });
	assert.deepEqual(nudgeGate({ ...now, fine: ["bars"] }), { ok: true });
	const fine = { ...now, fine: ["fast_food"] };
	assert.deepEqual(nudgeGate(fine), { ok: false, reason: "marked_fine" });
	const plan = await composeNudge(fine, { force: false });
	assert.equal(plan.send, false);
	if (!plan.send) assert.equal(plan.reason, "marked_fine");
});

test("verdicts that cannot be read leave the nudge working", async () => {
	assert.deepEqual(
		await fineOrNone("a", async () => {
			throw new Error("no such table");
		}),
		[],
	);
	assert.deepEqual(await fineOrNone("a", async () => new Set(["bars"])), [
		"bars",
	]);
});
