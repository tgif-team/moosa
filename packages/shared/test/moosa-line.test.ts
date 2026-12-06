import assert from "node:assert/strict";
import { test } from "node:test";
import {
	MOOSA_LINE_MAX,
	moosaLineQuerySchema,
	moosaLineSchema,
} from "../src/index";

test("the line query takes a known screen and an optional id and date", () => {
	assert.ok(moosaLineQuerySchema.safeParse({ screen: "today" }).success);
	assert.ok(
		moosaLineQuerySchema.safeParse({
			screen: "purchase",
			transactionId: "11111111-1111-4111-8111-111111111111",
			date: "2026-12-04",
		}).success,
	);
	assert.equal(moosaLineQuerySchema.safeParse({ screen: "x" }).success, false);
	assert.equal(
		moosaLineQuerySchema.safeParse({ screen: "day", date: "4 Dec" }).success,
		false,
	);
});

test("the line is short or null, with a key", () => {
	assert.ok(moosaLineSchema.safeParse({ line: null, key: "k" }).success);
	assert.equal(
		moosaLineSchema.safeParse({
			line: "x".repeat(MOOSA_LINE_MAX + 1),
			key: "k",
		}).success,
		false,
	);
	assert.equal(
		moosaLineSchema.safeParse({ line: "a", key: "" }).success,
		false,
	);
});
