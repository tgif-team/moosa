import assert from "node:assert/strict";
import { test } from "node:test";
import {
	cleanTitle,
	fallbackTitle,
	TITLE_MAX,
} from "../../src/lib/conversations/title";

test("cleanTitle strips quotes, spaces and a trailing full stop", () => {
	assert.equal(cleanTitle('  "November spending." '), "November spending");
	assert.equal(cleanTitle("“Lidl visits”"), "Lidl visits");
	assert.equal(cleanTitle("coffee limit check!"), "Coffee limit check");
});

test("cleanTitle collapses newlines and repeated spaces", () => {
	assert.equal(cleanTitle("Coffee\n\nlimit   check"), "Coffee limit check");
});

test("cleanTitle rejects empty, one-character, too long and too wordy titles", () => {
	assert.equal(cleanTitle(""), null);
	assert.equal(cleanTitle('  ""  '), null);
	assert.equal(cleanTitle("a"), null);
	assert.equal(cleanTitle("x".repeat(TITLE_MAX + 1)), null);
	assert.equal(cleanTitle("one two three four five six seven"), null);
});

test("cleanTitle accepts the limits: 40 characters and 6 words", () => {
	assert.equal(
		cleanTitle("x".repeat(TITLE_MAX)),
		"X".repeat(1) + "x".repeat(TITLE_MAX - 1),
	);
	assert.equal(cleanTitle("a b c d e f"), "A b c d e f");
});

test("cleanTitle keeps Hungarian accents and capitalises an accented first letter", () => {
	assert.equal(cleanTitle("„novemberi költések”"), "Novemberi költések");
	assert.equal(cleanTitle("élelmiszer kiadások."), "Élelmiszer kiadások");
	assert.equal(cleanTitle("őszi hűtés"), "Őszi hűtés");
});

test("fallbackTitle drops the trailing question mark and capitalises", () => {
	assert.equal(
		fallbackTitle("why was yesterday red?"),
		"Why was yesterday red",
	);
	assert.equal(fallbackTitle("  How much?!  "), "How much");
});

test("fallbackTitle for an empty question", () => {
	assert.equal(fallbackTitle(""), "New conversation");
	assert.equal(fallbackTitle("   ?  "), "New conversation");
});

test("fallbackTitle cuts a long question at a whole word with an ellipsis", () => {
	const t = fallbackTitle(
		"How much did I spend on groceries and delivery combined last month?",
	);
	assert.ok(t.endsWith("…"));
	const body = t.slice(0, -1);
	assert.ok(body.length <= TITLE_MAX);
	assert.equal(body, "How much did I spend on groceries and");
});

test("fallbackTitle cuts one very long word by characters", () => {
	const t = fallbackTitle("a".repeat(100));
	assert.equal(t, `A${"a".repeat(TITLE_MAX - 1)}…`);
});

test("fallbackTitle keeps Hungarian accents", () => {
	assert.equal(
		fallbackTitle("mennyit költöttem ételre tegnap?"),
		"Mennyit költöttem ételre tegnap",
	);
	assert.equal(fallbackTitle("évi összes kiadás?"), "Évi összes kiadás");
});
