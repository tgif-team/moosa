import assert from "node:assert/strict";
import { test } from "node:test";
import {
	knowsLineSchema,
	knowsResponseSchema,
	PURCHASE_CONTEXT_KINDS,
	PURCHASE_CONTEXT_LABELS,
} from "../src/index";

test("a profile line needs a source and may carry a way back", () => {
	const line = {
		id: "habit:1",
		kind: "habit",
		text: "Sundays are your biggest food delivery day.",
		evidence: "9 of the last 12 Sundays",
		source: "Noticed in your purchases. You said yes.",
		effect: null,
		remove: { type: "habit", id: "00000000-0000-4000-8000-000000000001" },
		link: null,
	};
	assert.equal(
		knowsResponseSchema.parse({ lines: [line], asking: [] }).lines.length,
		1,
	);
	assert.equal(
		knowsLineSchema.safeParse({ ...line, source: "" }).success,
		false,
	);
	assert.equal(
		knowsLineSchema.safeParse({ ...line, evidence: "x".repeat(121) }).success,
		false,
	);
	assert.deepEqual(
		Object.keys(PURCHASE_CONTEXT_LABELS).sort(),
		[...PURCHASE_CONTEXT_KINDS].sort(),
	);
});
