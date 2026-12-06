import assert from "node:assert/strict";
import { test } from "node:test";
import { goalOptionId, type TeachAsk } from "@moosa/shared";
import { askId, currentAsk, firstChoice, savedId } from "../lib/teach.ts";

const label = (category: string, goalId: string | null = null) => ({
	direction: "out" as const,
	category,
	note: null,
	goalId,
});

const mk = (key: string, direction: "in" | "out" = "out") =>
	({ key, direction }) as unknown as TeachAsk;

test("savedId: category, goal option, or null for words alone", () => {
	assert.equal(savedId(null), null);
	assert.equal(savedId(label("coffee")), "coffee");
	assert.equal(savedId(label("fitness", "g1")), goalOptionId("g1"));
	assert.equal(savedId({ ...label(""), note: "my words" }), null);
});

test("firstChoice: the saved answer wins over the guess", () => {
	const guess = { id: "bars", reason: "x" };
	assert.equal(firstChoice({ saved: label("coffee"), guess }), "coffee");
	assert.equal(firstChoice({ saved: null, guess }), "bars");
	assert.equal(firstChoice({ saved: null, guess: null }), null);
	// Words alone saved: falls back to the guess.
	assert.equal(
		firstChoice({ saved: { ...label(""), note: "hi" }, guess }),
		"bars",
	);
});

test("askId joins direction and key", () => {
	assert.equal(askId({ key: "k1", direction: "in" }), "in|k1");
});

test("currentAsk: the held ask stays, else the first not done", () => {
	const a = mk("a");
	const b = mk("b");
	const inA = mk("a", "in");
	assert.equal(currentAsk([a, b], null, []), a);
	assert.equal(currentAsk([a, b], null, ["out|a"]), b);
	// Direction is part of the identity.
	assert.equal(currentAsk([a, inA], null, ["out|a"]), inA);
	assert.equal(currentAsk([a, b], null, ["out|a", "out|b"]), null);
	// The held one stays even when a refetch dropped it.
	assert.equal(currentAsk([b], a, []), a);
	assert.equal(currentAsk([], null, []), null);
});
