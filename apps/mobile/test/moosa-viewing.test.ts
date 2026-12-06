import assert from "node:assert/strict";
import { test } from "node:test";
import { firstName, greeting, startersFor } from "../lib/moosa-suggestions";
import { viewingFrom } from "../lib/moosa-viewing";

test("a context comes back from its route param", () => {
	const v = {
		screen: "purchase",
		label: "Lidl · 3 450 Ft",
		transactionId: "0b9d6f2c-3c1e-4a51-9d4b-1f2e3d4c5b6a",
	};
	assert.deepEqual(viewingFrom(JSON.stringify(v)), v);
	assert.deepEqual(
		viewingFrom(
			JSON.stringify({
				screen: "day",
				label: " Yesterday ",
				date: "2026-12-05",
			}),
		),
		{ screen: "day", label: "Yesterday", date: "2026-12-05" },
	);
});

test("a malformed context is none", () => {
	assert.equal(viewingFrom(undefined), null);
	assert.equal(viewingFrom(["a", "b"]), null);
	assert.equal(viewingFrom("not json"), null);
	assert.equal(
		viewingFrom(JSON.stringify({ screen: "nope", label: "x" })),
		null,
	);
	assert.equal(
		viewingFrom(JSON.stringify({ screen: "today", label: "  " })),
		null,
	);
	// A bad date is dropped, the rest stays.
	assert.deepEqual(
		viewingFrom(JSON.stringify({ screen: "day", label: "Mon", date: "5 Dec" })),
		{ screen: "day", label: "Mon" },
	);
	assert.equal(
		viewingFrom(JSON.stringify({ screen: "today", label: "x".repeat(200) }))
			?.label.length,
		80,
	);
});

const GENERAL = [
	"Why did yesterday score the way it did?",
	"How did this week go?",
	"Lidl yesterday was planned",
];

test("first questions start with the screen's own, then fill up to four", () => {
	assert.deepEqual(
		startersFor({ screen: "purchase", label: "Lidl · 3 450 Ft" }, GENERAL),
		[
			"This one was planned",
			"How often do I buy there?",
			"Why did yesterday score the way it did?",
			"How did this week go?",
		],
	);
	assert.deepEqual(startersFor(null, GENERAL), GENERAL);
	// No question twice.
	assert.deepEqual(
		startersFor({ screen: "week", label: "This week" }, GENERAL),
		[
			"How did this week go?",
			"Why did yesterday score the way it did?",
			"Lidl yesterday was planned",
		],
	);
	assert.equal(
		startersFor({ screen: "day", label: "Yesterday" }, [])[0],
		"Why did yesterday score the way it did?",
	);
	assert.equal(
		startersFor({ screen: "day", label: "Mon 30 Nov" }, [])[0],
		"Why did Mon 30 Nov score the way it did?",
	);
});

test("the greeting uses the first name when there is one", () => {
	assert.equal(firstName("Péter Péntek"), "Péter");
	assert.equal(firstName("  "), null);
	assert.equal(firstName(undefined), null);
	assert.match(greeting("Péter"), /^Hi Péter\. Ask me/);
	assert.match(greeting(null), /^Ask me/);
});
