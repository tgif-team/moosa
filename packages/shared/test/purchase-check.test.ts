import assert from "node:assert/strict";
import { test } from "node:test";
import {
	purchaseCheckRequestSchema,
	purchaseCheckResponseSchema,
	reflectionSchema,
} from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

const request = {
	site: "wolt.com",
	pageTitle: "Checkout",
	items: [
		{ name: "Double Whopper menu", price: { amount: "3490", currency: "HUF" } },
	],
	total: { amount: "3490", currency: "HUF" },
};
const response = {
	checkId: "00000000-0000-0000-0000-000000000004",
	alignment: "off_goal",
	question: "Is this something you want?",
	goalWords: "spend less on delivery",
};
const reflection = {
	checkId: "00000000-0000-0000-0000-000000000004",
	reason: "Deadline tonight, no time to cook",
	decision: "continued",
};

test("purchase check fixtures parse", () => {
	assert.equal(ok(purchaseCheckRequestSchema, request), true);
	assert.equal(ok(purchaseCheckResponseSchema, response), true);
	assert.equal(ok(reflectionSchema, reflection), true);
});

test("purchaseCheckRequestSchema requires items and allows null prices", () => {
	assert.equal(
		ok(purchaseCheckRequestSchema, { ...request, items: [] }),
		false,
	);
	assert.equal(
		ok(purchaseCheckRequestSchema, {
			...request,
			items: [{ name: "Double Whopper menu", price: null }],
			total: null,
		}),
		true,
	);
});

test("purchaseCheckResponseSchema validates alignment and allows null goalWords", () => {
	assert.equal(
		ok(purchaseCheckResponseSchema, { ...response, alignment: "bad" }),
		false,
	);
	assert.equal(
		ok(purchaseCheckResponseSchema, { ...response, goalWords: null }),
		true,
	);
});

test("reflectionSchema validates decision and reason", () => {
	assert.equal(
		ok(reflectionSchema, { ...reflection, decision: "abandoned" }),
		false,
	);
	assert.equal(
		ok(reflectionSchema, {
			...reflection,
			decision: "continued",
			reason: "   ",
		}),
		false,
	);
	assert.equal(
		ok(reflectionSchema, { ...reflection, decision: "left", reason: "" }),
		true,
	);
	assert.equal(
		ok(reflectionSchema, { ...reflection, decision: "left", reason: "   " }),
		true,
	);
	assert.ok(reflectionSchema.shape.reason);
	assert.equal(
		ok(reflectionSchema, { ...reflection, reason: "a".repeat(501) }),
		false,
	);
});
