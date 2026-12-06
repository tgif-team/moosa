import assert from "node:assert/strict";
import { test } from "node:test";
import { buildPersona } from "@moosa/db";
import { type Goal, todayResponseSchema } from "@moosa/shared";
import { buildContext } from "../../src/lib/context";
import type { DayReflection } from "../../src/lib/pause/store";
import type { FinePattern } from "../../src/lib/review/fine";
import {
	buildWindow,
	LOOKBACK_DAYS,
	type RawTransaction,
	type RawWindow,
	scoreInputFor,
	timelineFor,
} from "../../src/lib/review/load";
import { fingerprint } from "../../src/lib/review/service";
import { computeDailyReview } from "../../src/lib/score/index";
import { addDays } from "../../src/lib/score/util";

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const row = (
	occurredAt: string,
	amount: string,
	category: string | null,
	merchantRaw = "SHOP",
): RawTransaction => ({
	id: id(),
	amount,
	currency: "HUF",
	merchantRaw,
	merchantName: null,
	category,
	occurredAt: new Date(occurredAt),
	source: "seed",
	locationType: null,
});

const goalA: Goal = {
	id: "00000000-0000-4000-9000-00000000000b",
	type: "limit",
	originalWords: "less delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const goalB: Goal = {
	id: "00000000-0000-4000-9000-00000000000a",
	type: "swap",
	originalWords: "gym days",
	situation: "on gym days",
	avoid: "fast food",
	prefer: "groceries",
};

const reflection = (reflectedAt: string): DayReflection => ({
	checkId: id(),
	site: "wolt.com",
	category: "delivery",
	alignment: "off_goal",
	total: { amount: "5000", currency: "HUF" },
	goalWords: "less delivery",
	reason: "Deadline, no time to cook",
	decision: "continued",
	reflectedAt,
});

const D = "2026-12-03"; // Thursday, CET (UTC+1)

/** Deterministic: the same rows and ids on every call. */
function raw(): RawWindow {
	n = 0;
	return {
		transactions: [
			row("2026-12-03T21:30:00Z", "5200", "delivery", "WOLT"), // 22:30 on 3 Dec
			row("2026-12-03T23:30:00Z", "3000", "fast_food"), // 00:30 on 4 Dec
			row("2026-12-02T22:59:00Z", "1200", "coffee"), // 23:59 on 2 Dec
			row("2026-12-03T08:00:00Z", "-2000", "shopping"), // refund
			row("2026-12-03T05:00:00Z", "3490", null, "NETFLIX.COM"),
			row(`${addDays(D, -LOOKBACK_DAYS - 1)}T12:00:00Z`, "999", "coffee"),
		],
		events: [
			{
				kind: "deadline",
				title: "Moodle: assignment due",
				startsAt: new Date("2026-12-04T22:59:00Z"),
				endsAt: new Date("2026-12-04T22:59:00Z"),
			},
			{
				kind: "class",
				title: "Anna szülinapi buli",
				startsAt: new Date("2026-12-03T17:00:00Z"),
				endsAt: new Date("2026-12-03T20:00:00Z"),
			},
		],
		workouts: [{ startedAt: new Date("2026-12-03T16:30:00Z") }],
		goals: [goalA, goalB],
		reflections: [
			reflection("2026-12-03T21:20:00Z"),
			reflection("2026-12-03T23:20:00Z"), // 4 Dec locally
		],
	};
}

test("window keeps spending only, on Budapest days", () => {
	const w = buildWindow(raw(), D, D);
	const amounts = w.transactions.map((x) => [
		x.date,
		x.transaction.money.amount,
	]);
	assert.deepEqual(amounts, [
		["2026-12-02", "1200"],
		["2026-12-03", "3490"],
		["2026-12-03", "5200"],
	]);
	const wider = buildWindow(raw(), D, addDays(D, 1));
	assert.equal(
		wider.transactions.at(-1)?.date,
		"2026-12-04",
		"00:30 local is the next day",
	);
	assert.deepEqual(
		w.goals.map((g) => g.id),
		[goalB.id, goalA.id],
		"goals sorted by id",
	);
});

test("score input for a day: window, contexts, reflections, fixed costs, exceptions", () => {
	const w = buildWindow(raw(), D, D);
	const input = scoreInputFor(w, D);
	assert.equal(input.date, D);
	assert.equal(input.timeZone, "Europe/Budapest");
	assert.deepEqual(
		input.transactions.map((t) => t.money.amount),
		["1200", "3490", "5200"],
		"later day and too-old purchases left out",
	);
	const delivery = input.transactions[2];
	const ctx = input.contexts.find((c) => c.transactionId === delivery.id);
	assert.ok(ctx);
	assert.equal(ctx.deadlineWithin48h, true);
	assert.equal(ctx.workoutToday, true);
	assert.equal(ctx.timeOfDay, "night");
	assert.equal(ctx.weekday, "thu");
	assert.equal(ctx.hoursBooked, 3);
	assert.equal(input.reflections?.length, 1);
	assert.equal(input.reflections?.[0].decision, "continued");
	assert.deepEqual(input.fixedCosts?.transactionIds, [
		input.transactions[1].id,
	]);
	assert.deepEqual(input.exceptionDays, [{ date: D, label: "birthday" }]);
	assert.deepEqual(input.purchaseContext, {});
	assert.equal(input.goals.length, 2);

	const timeline = timelineFor(w, input);
	assert.deepEqual(
		timeline.map((t) => [t.money.amount, t.fixedCost]),
		[
			["3490", true],
			["5200", false],
		],
	);
});

test("savings enter the input as a sorted plain record and move the fingerprint", () => {
	const saveId = "00000000-0000-4000-9000-0000000000a1";
	const withSaving = (cents: number) => ({
		...raw(),
		goals: [
			...raw().goals,
			{
				id: saveId,
				type: "save_toward" as const,
				originalWords: "save",
				target: { amount: "200000", currency: "HUF" },
				by: "2026-12-31",
			},
		],
		saving: {
			moves: [{ key: "vault", day: "2026-12-01", cents, currency: "HUF" }],
			goalOf: new Map(),
			startOf: new Map([[saveId, "2026-11-01"]]),
		},
	});
	const a = scoreInputFor(buildWindow(withSaving(100_000), D, D), D);
	const b = scoreInputFor(buildWindow(withSaving(200_000), D, D), D);
	assert.deepEqual(a.saving, {
		[saveId]: { saved: "1000.00", from: "2026-11-01" },
	});
	assert.notEqual(fingerprint(a), fingerprint(b));
	assert.equal(scoreInputFor(buildWindow(raw(), D, D), D).saving, undefined);
});

test("a range window gives the same input and fingerprint for a day", () => {
	const single = scoreInputFor(buildWindow(raw(), D, D), D);
	const range = scoreInputFor(
		buildWindow(raw(), addDays(D, -5), addDays(D, 1)),
		D,
	);
	assert.deepEqual(range, single);
	assert.equal(fingerprint(single), fingerprint(range));
	const changed = raw();
	changed.reflections.push(reflection("2026-12-03T10:00:00Z"));
	assert.notEqual(
		fingerprint(scoreInputFor(buildWindow(changed, D, D), D)),
		fingerprint(single),
	);
	const goalChanged = raw();
	goalChanged.goals = [
		{ ...goalA, cap: { amount: "8000", currency: "HUF" } },
		goalB,
	];
	assert.notEqual(
		fingerprint(scoreInputFor(buildWindow(goalChanged, D, D), D)),
		fingerprint(single),
	);
});

test("seeded persona maps to a full-stage review with a timeline", () => {
	const now = new Date("2026-12-04T09:00:00Z");
	const persona = buildPersona(now);
	const w = buildWindow(
		{
			transactions: persona.transactions.map((t) => ({
				id: t.id,
				amount: t.money.amount,
				currency: t.money.currency,
				merchantRaw: t.merchantRaw,
				merchantName: t.merchantName,
				category: t.category,
				occurredAt: new Date(t.occurredAt),
				source: t.source,
				locationType: t.locationType,
			})),
			events: persona.calendarEvents.map((e) => ({
				...e,
				startsAt: new Date(e.startsAt),
				endsAt: new Date(e.endsAt),
			})),
			workouts: persona.workouts.map((x) => ({
				startedAt: new Date(x.startedAt),
			})),
			goals: [{ ...persona.goal, id: goalA.id }],
			reflections: [],
		},
		"2026-12-03",
		"2026-12-03",
	);
	const input = scoreInputFor(w, "2026-12-03");
	// Contexts match the context builder run over every event and workout.
	const rows = persona.transactions.map((t) => ({
		...t,
		occurredAt: new Date(t.occurredAt),
	}));
	const allEvents = persona.calendarEvents.map((e) => ({
		...e,
		startsAt: new Date(e.startsAt),
		endsAt: new Date(e.endsAt),
	}));
	const allWorkouts = persona.workouts.map((x) => ({
		startedAt: new Date(x.startedAt),
	}));
	assert.equal(input.contexts.length, input.transactions.length);
	for (const ctx of input.contexts) {
		const row = rows.find((r) => r.id === ctx.transactionId);
		assert.ok(row);
		assert.deepEqual(
			ctx,
			buildContext({
				transaction: row,
				events: allEvents,
				workouts: allWorkouts,
				transactions: rows,
			}),
		);
	}
	assert.ok(
		input.fixedCosts?.transactionIds?.length,
		"subscriptions are fixed",
	);
	const review = computeDailyReview(input);
	assert.equal(review.stage, "full");
	assert.notEqual(review.score, null);
	const body = {
		...review,
		timeline: timelineFor(w, input),
		provisional: false,
		askAbout: [],
		askLeft: 0,
		askTotal: 0,
	};
	assert.ok(body.timeline.some((t) => t.category === "delivery"));
	const parsed = todayResponseSchema.safeParse(body);
	assert.ok(parsed.success, JSON.stringify(parsed.error?.issues));
	assert.deepEqual(parsed.data, body, "nothing stripped by the schema");
});

test("the AI setting and the confirmed habits are part of the fingerprint", () => {
	const input = scoreInputFor(buildWindow(raw(), D, D), D);
	const on = fingerprint(input, { ai: true, habitIds: ["a"] });
	assert.equal(on, fingerprint(input, { ai: true, habitIds: ["a"] }));
	assert.notEqual(on, fingerprint(input, { ai: false, habitIds: [] }));
	assert.notEqual(on, fingerprint(input, { ai: true, habitIds: ["a", "b"] }));
	assert.equal(
		fingerprint(input, { ai: true, habitIds: ["b", "a"] }),
		fingerprint(input, { ai: true, habitIds: ["a", "b"] }),
	);
});

const FINE: FinePattern = {
	key: "deadline:delivery",
	category: "delivery",
	situation: {
		kind: "deadline",
		weekday: null,
		timeOfDay: null,
		label: "days before a deadline",
	},
};

test("fine patterns merge into the purchase context; the user's answer wins; none means identical input", () => {
	const base = { ...raw(), reflections: [] };
	const delivery = base.transactions[0].id;
	const w = buildWindow({ ...base, finePatterns: [FINE] }, D, D);
	const fine = scoreInputFor(w, D);
	assert.equal(fine.purchaseContext?.[delivery], "treat");
	assert.equal(fine.fineLabels?.[delivery], "days before a deadline");

	const answered = scoreInputFor(
		buildWindow(
			{
				...base,
				finePatterns: [FINE],
				purchaseContexts: [{ transactionId: delivery, kind: "impulse" }],
			},
			D,
			D,
		),
		D,
	);
	assert.equal(answered.purchaseContext?.[delivery], "impulse");
	assert.equal("fineLabels" in answered, false);

	const plain = scoreInputFor(buildWindow(base, D, D), D);
	const empty = scoreInputFor(
		buildWindow({ ...base, finePatterns: [] }, D, D),
		D,
	);
	assert.deepEqual(empty, plain);
	assert.equal("fineLabels" in plain, false);
	assert.deepEqual(plain.purchaseContext, {});
});

test("a fine-for-me purchase over the goal's weekly limit gets no treat and no label", () => {
	const base = { ...raw(), reflections: [] };
	const delivery = base.transactions[0].id; // 5200 on Thu 3 Dec, deadline within 48h
	// Earlier the same week (Tue 1 Dec), no deadline yet: 6000 on the 10000 limit.
	const earlier = row("2026-12-01T12:00:00Z", "6000", "delivery", "WOLT");
	const w = buildWindow(
		{
			...base,
			transactions: [...base.transactions, earlier],
			finePatterns: [FINE],
		},
		D,
		D,
	);
	const input = scoreInputFor(w, D);
	assert.equal(input.purchaseContext?.[delivery], undefined);
	assert.equal("fineLabels" in input, false);
});

test("a note-only answer keeps the purchase out of the fine rule", () => {
	const base = { ...raw(), reflections: [] };
	const delivery = base.transactions[0].id;
	const input = scoreInputFor(
		buildWindow(
			{
				...base,
				finePatterns: [FINE],
				purchaseContexts: [{ transactionId: delivery, kind: null }],
			},
			D,
			D,
		),
		D,
	);
	assert.equal("fineLabels" in input, false);
	assert.equal(input.purchaseContext?.[delivery], undefined);
});

test("timeline: a fine pattern or the user's answer beats Moosa's hard-day guess", () => {
	const base = { ...raw(), reflections: [] };
	const delivery = base.transactions[0].id;
	const netflix = base.transactions[4].id;
	const mark = { band: "excuse" as const, reason: "long day" };
	const withMarks = (rawWin: RawWindow) => {
		const w = buildWindow(rawWin, D, D);
		const input = scoreInputFor(w, D);
		return timelineFor(w, {
			...input,
			hardDay: { [delivery]: mark, [netflix]: mark },
		});
	};
	const find = (tl: ReturnType<typeof timelineFor>, tid: string) =>
		tl.find((x) => x.id === tid);

	const fine = withMarks({ ...base, finePatterns: [FINE] });
	assert.equal(find(fine, delivery)?.autoContext, undefined, "fine covers it");
	assert.equal(find(fine, netflix)?.autoContext?.kind, "rough_day");

	const answered = withMarks({
		...base,
		purchaseContexts: [{ transactionId: delivery, kind: "impulse" }],
	});
	assert.equal(find(answered, delivery)?.autoContext, undefined);
	assert.equal(find(answered, netflix)?.autoContext?.kind, "rough_day");

	const guess = withMarks(base);
	assert.equal(find(guess, delivery)?.autoContext?.kind, "rough_day");
});
