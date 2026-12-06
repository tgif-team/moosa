import assert from "node:assert/strict";
import { test } from "node:test";
import { deckLabel } from "../lib/moosa-deck";

test("the deck button names how many questions wait", () => {
	assert.equal(deckLabel(0), "Open the questions");
	assert.equal(deckLabel(1), "Sort 1 question");
	assert.equal(deckLabel(7), "Sort 7 questions");
});
