import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContributorKey, PurchaseContextKind } from "@moosa/shared";
import { PURCHASE_CONTEXT_KINDS } from "@moosa/shared";
import { contextCopy } from "../lib/purchase-context-copy.ts";
import {
	type AskReason,
	answerLine,
	answerTag,
	askReasonLine,
	askReasonsOf,
	breakdownCopy,
	breakdownTags,
	dayCardCopy,
	dayScoreLine,
	pullLine,
	rowTag,
	runEndLine,
	weightLine,
} from "../lib/today-copy.ts";

const KEYS: ContributorKey[] = [
	"goals",
	"spending_rhythm",
	"conscious_choices",
	"day_fit",
];

// Words the voice rules keep out of Today (docs/DESIGN.md, #110).
const BANNED = /\b(should|fail\w*|bad|overspent|warning)\b|[·•]/i;

const KINDS: readonly PurchaseContextKind[] = PURCHASE_CONTEXT_KINDS;

const REASON_SETS: AskReason[][] = [
	["off_goal"],
	["late_night"],
	["off_goal", "late_night"],
];

function allLines(): string[] {
	return [
		...Object.values(breakdownTags),
		...Object.values(breakdownCopy),
		...KEYS.flatMap((k) => [pullLine(k, "down"), pullLine(k, "up")]),
		weightLine(0.4),
		...REASON_SETS.flatMap((r) => [
			askReasonLine(r),
			askReasonLine(r, "delivery"),
			askReasonLine(r, "Wolt"),
		]),
		...KINDS.map(answerLine),
		dayScoreLine("yesterday", 37),
		dayScoreLine("today", 37),
		runEndLine("yesterday"),
		runEndLine("today"),
		...Object.values(dayCardCopy),
	];
}

test("today copy: every contributor has a line both ways", () => {
	assert.equal(pullLine("goals", "down"), "Goals pulled it down most");
	assert.equal(pullLine("goals", "up"), "Goals carried it");
	assert.equal(pullLine("day_fit", "down"), "Day fit pulled it down most");
	for (const k of KEYS) {
		assert.ok(pullLine(k, "down").length > 0);
		assert.ok(pullLine(k, "up").length > 0);
	}
});

test("today copy: the weight line is a whole percent", () => {
	assert.equal(weightLine(0.4), "Counts for 40% of the score");
	assert.equal(weightLine(0.2667), "Counts for 27% of the score");
});

test("today copy: no verdict words and no dot bullets", () => {
	for (const line of allLines()) assert.doesNotMatch(line, BANNED, line);
});

test("today copy: why Moosa asks, from one reason or both", () => {
	assert.equal(askReasonLine(["late_night"]), "Late at night");
	assert.equal(askReasonLine("late_night"), "Late at night");
	assert.equal(askReasonLine(["off_goal"]), "Outside one of your goals");
	assert.equal(askReasonLine(["off_goal"], "Wolt"), "Outside your Wolt limit");
	// A category key reads as the app's own words for it.
	assert.equal(
		askReasonLine(["off_goal"], "delivery"),
		"Outside your food delivery limit",
	);
	assert.equal(
		askReasonLine(["off_goal"], "fast_food"),
		"Outside your fast food limit",
	);
	// Late night first, whatever order the server sends.
	assert.equal(
		askReasonLine(["off_goal", "late_night"], "coffee"),
		"Late at night, outside your coffee limit",
	);
	assert.equal(
		askReasonLine(["late_night", "off_goal"]),
		"Late at night, outside one of your goals",
	);
	// A blank subject is no subject; late night ignores the subject.
	assert.equal(askReasonLine(["off_goal"], "  "), "Outside one of your goals");
	assert.equal(askReasonLine(["late_night"], "delivery"), "Late at night");
});

test("today copy: the reasons come from `reasons` when sent, else `reason`", () => {
	assert.deepEqual(askReasonsOf({ reason: "off_goal" }), ["off_goal"]);
	assert.deepEqual(
		askReasonsOf({ reason: "off_goal", reasons: ["off_goal", "late_night"] }),
		["off_goal", "late_night"],
	);
	assert.deepEqual(askReasonsOf({ reason: "late_night", reasons: [] }), [
		"late_night",
	]);
});

test("today copy: every answer kind has a line", () => {
	assert.deepEqual(KINDS.map(answerLine), [
		"Counted as planned.",
		"Counted as needed.",
		"Counted as a rough day.",
		"Counted as a treat.",
		"Counted as it was.",
	]);
});

test("today copy: the five answer lines share one form, with no points", () => {
	for (const kind of KINDS) {
		const line = answerLine(kind);
		assert.match(line, /^Counted as [a-z ]+\.$/, line);
		assert.doesNotMatch(line, /\d|point|!/i, line);
	}
	assert.equal(new Set(KINDS.map(answerLine)).size, KINDS.length);
});

test("answerTag gives a short word for every kind", () => {
	assert.deepEqual(PURCHASE_CONTEXT_KINDS.map(answerTag), [
		"planned",
		"needed",
		"rough day",
		"treat",
		"wanted it",
	]);
});

test("rowTag puts fixed cost first, then the answer, then the goal", () => {
	assert.deepEqual(
		rowTag(
			{ fixedCost: true, category: "transfer", contextKind: "planned" },
			"delivery",
		),
		{ label: "not spending", variant: "soft" },
	);
	assert.deepEqual(
		rowTag(
			{ fixedCost: true, category: "saved", contextKind: null },
			undefined,
		),
		{ label: "saved", variant: "soft" },
	);
	assert.deepEqual(
		rowTag(
			{ fixedCost: true, category: "bills", contextKind: "planned" },
			undefined,
		),
		{ label: "fixed cost", variant: "soft" },
	);
	assert.deepEqual(
		rowTag(
			{ fixedCost: false, category: "food", contextKind: "impulse" },
			"delivery",
		),
		{ label: "wanted it", variant: "soft" },
	);
	assert.deepEqual(
		rowTag(
			{ fixedCost: false, category: "food", contextKind: null },
			"delivery",
		),
		{ label: "delivery", variant: "solid" },
	);
	assert.equal(
		rowTag(
			{ fixedCost: false, category: "food", contextKind: undefined },
			undefined,
		),
		null,
	);
});

test("today copy: the day's score after an answer", () => {
	assert.equal(dayScoreLine("yesterday", 37), "Yesterday is 37.");
	assert.equal(dayScoreLine("today", 37), "Today is 37 so far.");
	assert.equal(dayScoreLine("today", 36.6), "Today is 37 so far.");
});

test("today copy: the end of the run, never final for today", () => {
	assert.equal(runEndLine("yesterday"), "Yesterday is settled.");
	assert.doesNotMatch(runEndLine("today"), /settled|final|done/i);
});

test("today copy: the small labels reuse the purchase context words", () => {
	assert.equal(dayCardCopy.caption, "Before your score settles");
	assert.equal(dayCardCopy.caption, contextCopy.cardTitle);
	assert.equal(dayCardCopy.addWords, "Add a few words");
	assert.equal(dayCardCopy.addWords, contextCopy.notePlaceholder);
	assert.equal(dayCardCopy.roomToday, "Room today");
});
