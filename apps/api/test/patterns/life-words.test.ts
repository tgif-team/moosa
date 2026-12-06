import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createGoalSchema,
	type PatternSituation,
	patternsResponseSchema,
} from "@moosa/shared";
import {
	explainInput,
	ruleSentence,
	usesOf,
} from "../../src/lib/patterns/explain";
import { makePatternService, swapDraft } from "../../src/lib/patterns/service";
import { emptyRaw, found, purchasesOf } from "./fixtures";
import { memoryStore } from "./memory-store";

type Kind = PatternSituation["kind"];

const situation = (kind: Kind, label: string): PatternSituation => ({
	kind,
	weekday: null,
	timeOfDay: null,
	label,
});

test("usesOf: which connection each situation is read from", () => {
	const expected: Record<Kind, ("calendar" | "workouts")[]> = {
		long_weekday: ["calendar"],
		long_day: ["calendar"],
		late_day: ["calendar"],
		deadline: ["calendar"],
		before_deadline: ["calendar"],
		gym_day: ["workouts"],
		after_workout: ["workouts"],
		weekday: [],
		time_of_day: [],
		long_since_food: [],
	};
	for (const [kind, uses] of Object.entries(expected))
		assert.deepEqual(usesOf({ kind: kind as Kind }), uses, kind);
});

const afterWorkout = (over = {}) =>
	found({
		key: "after_workout:fast_food",
		situation: situation("after_workout", "workouts"),
		matched: 3,
		of: 4,
		...over,
	});

test("ruleSentence: after_workout reads as workouts, within 2 hours", () => {
	assert.equal(
		ruleSentence(afterWorkout()),
		"After 3 of your last 4 workouts you bought fast food within 2 hours. That is about 3 875 Ft a week.",
	);
	assert.equal(
		ruleSentence(
			afterWorkout({ weeklyCost: { amount: "0", currency: "HUF" } }),
		),
		"After 3 of your last 4 workouts you bought fast food within 2 hours.",
	);
});

test("explainInput: after_workout is never sent to the model, late_day is", () => {
	assert.equal(explainInput(afterWorkout()), null);
	const late = explainInput(
		found({ situation: situation("late_day", "days booked past 6 pm") }),
	);
	assert.equal(late?.situation, "days booked past 6 pm");
});

test("swapDraft: late_day, before_deadline and after_workout", () => {
	const draft = (kind: Kind, label: string) =>
		createGoalSchema.parse(
			swapDraft({
				situation: situation(kind, label),
				category: "delivery",
			}),
		);
	const late = draft("late_day", "days booked past 6 pm");
	assert.equal(late.type, "swap");
	assert.equal(late.type === "swap" && late.situation, "long days");
	assert.equal(
		late.originalWords,
		"On days with 7 or more booked hours, I'd like to choose groceries over delivery.",
	);
	const eve = draft("before_deadline", "days before a deadline");
	assert.equal(eve.type === "swap" && eve.situation, "deadline days");
	assert.equal(
		eve.originalWords,
		"When a deadline is within two days, I'd like to choose groceries over delivery.",
	);
	const gym = draft("after_workout", "workouts");
	assert.equal(gym.type === "swap" && gym.situation, "gym days");
	assert.equal(
		gym.originalWords,
		"On gym days, I'd like to choose groceries over delivery.",
	);
});

function setup() {
	const pattern = afterWorkout();
	const other = found({
		key: "late_day:delivery",
		category: "delivery",
		situation: situation("late_day", "days booked past 6 pm"),
		weeklyCost: { amount: "100", currency: "HUF" },
	});
	const store = memoryStore();
	const service = makePatternService({
		store,
		loadRaw: async () => emptyRaw(),
		purchases: async () => purchasesOf([pattern, other]),
		detect: () => ({ patterns: [pattern, other], learning: false }),
		explainer: { write: async () => null, isLive: false },
		goals: async () => [],
		now: () => new Date("2026-12-05T10:00:00Z"),
	});
	return { service, store };
}

test("list: `uses` is on the wire", async () => {
	const { service } = setup();
	const res = await service.list("a");
	assert.deepEqual(patternsResponseSchema.parse(res), res);
	assert.deepEqual(
		res.patterns.map((p) => [p.category, p.uses]),
		[
			["fast_food", ["workouts"]],
			["delivery", ["calendar"]],
		],
	);
});

test("not_me: accepted, hides the pattern, and can be taken back", async () => {
	const { service } = setup();
	const [first, second] = (await service.list("a")).patterns;
	const id = first?.id as string;

	const saved = await service.verdict("a", id, "not_me");
	assert.equal(saved?.pattern.verdict, "not_me");
	let listed = (await service.list("a")).patterns;
	assert.deepEqual(
		listed.map((p) => p.id),
		[second?.id],
	);

	// Fine hides too; both come back with "none".
	const undone = await service.verdict("a", id, "none");
	assert.equal(undone?.pattern.verdict, "none");
	listed = (await service.list("a")).patterns;
	assert.equal(listed.length, 2);
});

test("not_me: someone else's pattern is not found", async () => {
	const { service } = setup();
	const id = (await service.list("a")).patterns[0]?.id as string;
	assert.equal(await service.verdict("b", id, "not_me"), null);
	assert.equal((await service.list("a")).patterns.length, 2);
});
