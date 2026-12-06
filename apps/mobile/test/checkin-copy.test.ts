import assert from "node:assert/strict";
import { test } from "node:test";
import { checkinCopy, checkinSummary, tipLabel } from "../lib/checkin-copy";

test("the folded check-in reads as one plain line", () => {
	assert.equal(checkinSummary("good", []), "Yesterday felt good");
	assert.equal(
		checkinSummary("rough", ["tired", "stressed"]),
		"Yesterday felt rough, tired, stressed",
	);
	assert.ok(
		!checkinSummary("rough", ["tired"]).includes("·"),
		"no middle dots",
	);
});

test("the card says it never changes the score, and the line never goes to the AI", () => {
	assert.match(checkinCopy.why, /never changes your score/);
	assert.match(checkinCopy.notePrivacy, /Never sent to the AI/);
});

test("the morning after, the tip is for today", () => {
	assert.equal(tipLabel(true), "Try today");
	assert.equal(tipLabel(false), "Try tomorrow");
});
