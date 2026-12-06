import assert from "node:assert/strict";
import { test } from "node:test";
import { parseLight } from "../components/moosa/light.ts";

test("bold spans", () => {
	assert.deepEqual(parseLight("You spent **EUR 40** on food"), [
		{
			kind: "para",
			spans: [
				{ text: "You spent ", bold: false },
				{ text: "EUR 40", bold: true },
				{ text: " on food", bold: false },
			],
		},
	]);
});

test("bullets and numbers", () => {
	assert.deepEqual(
		parseLight("Two things:\n- **Rent** is due\n* Coffee\n1. First\n2. Second"),
		[
			{ kind: "para", spans: [{ text: "Two things:", bold: false }] },
			{
				kind: "bullet",
				spans: [
					{ text: "Rent", bold: true },
					{ text: " is due", bold: false },
				],
			},
			{ kind: "bullet", spans: [{ text: "Coffee", bold: false }] },
			{ kind: "number", n: 1, spans: [{ text: "First", bold: false }] },
			{ kind: "number", n: 2, spans: [{ text: "Second", bold: false }] },
		],
	);
});

test("stray stars stay text", () => {
	assert.deepEqual(parseLight("a **b and 2 * 3"), [
		{ kind: "para", spans: [{ text: "a **b and 2 * 3", bold: false }] },
	]);
});

test("plain text is one paragraph", () => {
	assert.deepEqual(parseLight("Hello there."), [
		{ kind: "para", spans: [{ text: "Hello there.", bold: false }] },
	]);
});
