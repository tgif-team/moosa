import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
	createGoalSchema,
	goalDraftsSchema,
	goalInputSchema,
	goalSchema,
} from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

const limit = {
	type: "limit",
	originalWords: "spend less on delivery",
	subject: "food delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};
const swap = {
	type: "swap",
	originalWords: "eat better on gym days",
	situation: "gym days",
	avoid: "fast food",
	prefer: "a proper meal",
};
const save = {
	type: "save_toward",
	originalWords: "save for a trip",
	target: { amount: "150000", currency: "HUF" },
	by: "2027-06-01",
};

test("goalDraftsSchema accepts 1-3 drafts", () => {
	assert.equal(ok(goalDraftsSchema, { goals: [limit, swap, save] }), true);
	assert.equal(ok(goalDraftsSchema, { goals: [] }), false);
	assert.equal(
		ok(goalDraftsSchema, { goals: [limit, swap, save, limit] }),
		false,
	);
});

test("createGoalSchema requires cap on limit and a known type", () => {
	assert.equal(ok(createGoalSchema, { ...limit, cap: undefined }), false);
	assert.equal(ok(createGoalSchema, { ...swap, type: "nudge" }), false);
});

test("goalSchema requires an id", () => {
	assert.equal(
		ok(goalSchema, { ...swap, id: "00000000-0000-0000-0000-000000000002" }),
		true,
	);
	assert.equal(ok(goalSchema, swap), false);
});

test("goalInputSchema trims text and bounds its length", () => {
	assert.equal(ok(goalInputSchema, { text: "   " }), false);
	assert.equal(ok(goalInputSchema, { text: "x".repeat(1001) }), false);
});

test("goalDraftsSchema converts to JSON Schema", () => {
	assert.doesNotThrow(() => z.toJSONSchema(goalDraftsSchema));
});
