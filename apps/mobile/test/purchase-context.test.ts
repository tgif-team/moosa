import assert from "node:assert/strict";
import { test } from "node:test";
import { PURCHASE_CONTEXT_KINDS, type PurchaseContext } from "@moosa/shared";
import {
	answerNote,
	CONTEXT_CHOICES,
	canSaveNote,
	contextBody,
	contextCopy,
	kindLabel,
	NOTE_MAX,
	settleLine,
} from "../lib/purchase-context-copy.ts";

const saved = (over: Partial<PurchaseContext>): PurchaseContext => ({
	kind: "planned",
	note: null,
	source: "transaction",
	decidedBy: "user",
	updatedAt: "2026-12-05T10:00:00.000Z",
	...over,
});

test("the five quick answers, in order, cover every kind", () => {
	assert.deepEqual(
		CONTEXT_CHOICES.map((c) => c.label),
		[
			"Planned it",
			"Needed it",
			"Rough day",
			"A treat, on purpose",
			"Just wanted it",
		],
	);
	assert.deepEqual(
		CONTEXT_CHOICES.map((c) => c.kind),
		[...PURCHASE_CONTEXT_KINDS],
	);
	assert.equal(kindLabel("rough_day"), "Rough day");
	assert.equal(NOTE_MAX, 280);
});

test("the wording is calm: no guilt words, no 'should', no middle dots", () => {
	const all = [
		...Object.values(contextCopy),
		...CONTEXT_CHOICES.map((c) => c.label),
		settleLine("yesterday"),
		settleLine("today"),
	].join(" ");
	assert.doesNotMatch(
		all,
		/\b(should|fail|bad|overspent|warning|guilt|shame)\b/i,
	);
	assert.ok(!all.includes("·"));
	assert.equal(contextCopy.cardTitle, "Before your score settles");
	assert.equal(
		settleLine("yesterday"),
		"A few purchases pulled yesterday down. What was going on?",
	);
	assert.equal(contextCopy.section, "What was going on?");
	assert.equal(contextCopy.forNow, "for now");
});

test("a tapped answer keeps the words typed so far; words alone go without a kind", () => {
	assert.deepEqual(contextBody("", "treat"), { kind: "treat", note: null });
	assert.deepEqual(contextBody("  exam week ", "rough_day"), {
		kind: "rough_day",
		note: "exam week",
	});
	assert.deepEqual(contextBody("exam week"), { note: "exam week" });
	assert.deepEqual(contextBody("   "), { note: null });
});

test("Save shows only for changed words that can be kept", () => {
	assert.equal(canSaveNote("", null), false);
	assert.equal(canSaveNote("long day", null), true);
	assert.equal(canSaveNote("long day", saved({ note: "long day" })), false);
	assert.equal(
		canSaveNote("", saved({ note: "long day" })),
		true,
		"clear words beside an answer",
	);
	assert.equal(canSaveNote("", saved({ kind: null, note: "x" })), true);
});

test("the line under a saved answer says when the AI picked it or only words were kept", () => {
	assert.equal(answerNote(null), null);
	assert.equal(answerNote(saved({})), null);
	assert.equal(answerNote(saved({ decidedBy: "ai" })), contextCopy.aiPicked);
	assert.equal(
		answerNote(saved({ kind: null, note: "hm" })),
		contextCopy.noteOnly,
	);
});
