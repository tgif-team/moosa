import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
	createGoalSchema,
	goalDraftsSchema,
	goalInputSchema,
	goalPurpose,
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

// #227: a saving goal's purpose next to its amount line.
test("goalPurpose gives the short line back, tidied", () => {
	assert.equal(goalPurpose("Car maintenance fund"), "Car maintenance fund");
	assert.equal(goalPurpose("  Lisszaboni   út \n"), "Lisszaboni út");
	assert.equal(goalPurpose("Új télikabát."), "Új télikabát");
	assert.equal(goalPurpose("- Nyaralás;"), "Nyaralás");
});

test("goalPurpose is null when there is nothing to show", () => {
	assert.equal(goalPurpose(undefined), null);
	assert.equal(goalPurpose(""), null);
	assert.equal(goalPurpose("   "), null);
	assert.equal(goalPurpose("-"), null);
	assert.equal(goalPurpose("“ ”"), null);
});

test("goalPurpose is null for a purpose that says nothing", () => {
	for (const words of ["Save money", "save money.", "Savings", "Saving goal"])
		assert.equal(goalPurpose(words), null, words);
	assert.equal(goalPurpose("Save for a trip"), "Save for a trip");
});

test("goalPurpose drops trailing ! ? and …", () => {
	assert.equal(goalPurpose("Car fund!"), "Car fund");
	assert.equal(goalPurpose("Car fund?"), "Car fund");
	assert.equal(goalPurpose("Car fund…"), "Car fund");
});

test("goalPurpose is null when it only repeats what is already shown", () => {
	const amount = "15\u00A0000\u00A0Ft every week";
	assert.equal(goalPurpose("Saving", "Saving", amount), null);
	assert.equal(goalPurpose("15 000 Ft every week", "Saving", amount), null);
	assert.equal(goalPurpose("saving!", "Saving", amount), null);
	assert.equal(goalPurpose("Car fund", "Saving", amount), "Car fund");
});

test("goalPurpose drops wrapping quotes and keeps inner ones single", () => {
	assert.equal(goalPurpose("“Lisbon trip”"), "Lisbon trip");
	assert.equal(goalPurpose('"Lisbon trip"'), "Lisbon trip");
	assert.equal(goalPurpose("„Nyaralás”"), "Nyaralás");
	assert.equal(goalPurpose("‘Lisbon trip’"), "Lisbon trip");
	assert.equal(goalPurpose("'Lisbon trip'"), "Lisbon trip");
	assert.equal(goalPurpose("“‘Lisbon’”"), "Lisbon");
	assert.equal(goalPurpose("My “dream” bike"), "My ‘dream’ bike");
	assert.equal(goalPurpose('My "dream" bike'), "My ‘dream’ bike");
	assert.equal(goalPurpose("Kids' bikes"), "Kids' bikes");
	assert.equal(goalPurpose("Bike for “Anna”"), "Bike for ‘Anna’");
	assert.equal(goalPurpose("“My” bike"), "‘My’ bike");
	assert.equal(goalPurpose("„Új” kabát"), "‘Új’ kabát");
	assert.equal(goalPurpose('Car fund "new"'), "Car fund ‘new’");
	assert.equal(goalPurpose("“Anna” and “Bob”"), "‘Anna’ and ‘Bob’");
	assert.equal(goalPurpose("‚Kids’"), "Kids");
	assert.equal(goalPurpose("Bike “"), "Bike");
	assert.equal(goalPurpose('"Lisbon trip'), "Lisbon trip");
});

test("goalPurpose cuts a long line at a word, with an ellipsis", () => {
	const long =
		"A new road bike for the summer races and the long rides with friends";
	const cut = goalPurpose(long);
	assert.equal(cut, "A new road bike for the summer races and…");
	assert.ok((cut ?? "").length <= 41);
	const word = "x".repeat(60);
	assert.equal(goalPurpose(word), `${"x".repeat(40)}…`);
});
