import assert from "node:assert/strict";
import { test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { maskName, readSplit, splitState } = await import(
	"../src/lib/money/split-words"
);
const { answerOf, choicesOf } = await import("../src/lib/money/to-sort");

test("the person's name never reaches the model (#199)", () => {
	const words =
		"Márton drove me home, the 1 Ft ones to marton were just testing. Kertai said thanks";
	const masked = maskName(words, "Marton Kertai");
	assert.ok(!/m[aá]rton/i.test(masked));
	assert.ok(!/kertai/i.test(masked));
	assert.match(masked, /them drove me home/);
	// A word that merely contains the name is left alone.
	assert.equal(maskName("Martonvasar trip", "Marton"), "Martonvasar trip");
});

test("the model sees place, date and amount only", () => {
	const state = splitState(
		[
			{ id: "a", day: "2026-10-18", amount: "-2700.00", currency: "HUF" },
			{ id: "b", day: "2026-12-05", amount: "-1.00", currency: "HUF" },
		],
		"the first was a concert ticket",
	);
	assert.deepEqual(state.payments[0], {
		payment: "p1",
		order: "first (oldest first)",
		date: "2026-10-18",
		amount: "2700 HUF",
	});
	assert.ok(!JSON.stringify(state).includes('"id"'));
});

test("split answers map back; unsure ones stay open", () => {
	const choices = choicesOf(true, null);
	const payments = [
		{ id: "a", day: "2026-10-18", amount: "-2700", currency: "HUF" },
		{ id: "b", day: "2026-12-05", amount: "-1", currency: "HUF" },
		{ id: "c", day: "2026-12-06", amount: "-1", currency: "HUF" },
	];
	const pick = (choice: string, confidence: number) => ({
		type: "choice" as const,
		choice,
		confidence,
		probabilities: {},
	});
	const lines = readSplit(
		payments,
		{
			p1: pick("entertainment", 0.8),
			p2: pick("testing", 0.7),
			p3: pick("unclear", 0.9),
		},
		choices,
	);
	assert.equal(lines[0]?.choice?.label, "Going out or a trip");
	assert.equal(lines[1]?.choice?.label, "Just testing");
	assert.equal(lines[2]?.choice, null);
});

test("'Just testing' saves as not spending with a note", () => {
	assert.deepEqual(answerOf("testing", undefined), {
		category: "transfer",
		note: "Just testing",
	});
	assert.deepEqual(answerOf("transport", undefined), { category: "transport" });
	assert.deepEqual(answerOf(undefined, "hi"), { note: "hi" });
	assert.ok(choicesOf(true, null).some((c) => c.id === "testing"));
	assert.ok(!choicesOf(false, null).some((c) => c.id === "testing"));
});
