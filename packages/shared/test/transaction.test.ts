import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
	CATEGORY_LABELS,
	CATEGORY_PRESETS,
	categoryLabel,
	categorySchema,
	categoryWords,
	createTransactionSchema,
	readableKeys,
	sentenceCase,
	transactionSchema,
} from "../src/index";

const tx = {
	id: "00000000-0000-0000-0000-000000000001",
	money: { amount: "3490", currency: "HUF" },
	merchantRaw: "BK 0423 BUDAPEST",
	merchantName: "Burger King",
	category: "fast_food",
	occurredAt: "2026-12-01T16:40:00Z",
	source: "seed",
};

test("transactionSchema parses a full transaction", () => {
	assert.deepEqual(transactionSchema.parse(tx), tx);
});

test("transactionSchema accepts null merchantName and category", () => {
	assert.equal(
		transactionSchema.safeParse({ ...tx, merchantName: null, category: null })
			.success,
		true,
	);
});

test("transactionSchema rejects unknown source", () => {
	assert.equal(
		transactionSchema.safeParse({ ...tx, source: "carrier_pigeon" }).success,
		false,
	);
});

test("categorySchema normalizes free text", () => {
	assert.equal(categorySchema.parse("  Fast Food "), "fast_food");
	assert.equal(categorySchema.parse("Bubble Tea"), "bubble_tea");
	assert.equal(categorySchema.safeParse("   ").success, false);
});

test("CATEGORY_PRESETS lists the presets", () => {
	assert.equal(CATEGORY_PRESETS.includes("fast_food"), true);
	assert.equal(CATEGORY_PRESETS.includes("health"), true);
	assert.equal(CATEGORY_PRESETS.length, 12);
	assert.equal(CATEGORY_PRESETS.includes("saved" as never), false);
	assert.equal(CATEGORY_LABELS.saved, "Saved / invested");
	assert.equal(CATEGORY_LABELS.dont_remember, "Don't remember");
});

test("createTransactionSchema drops id", () => {
	const result = createTransactionSchema.safeParse({ ...tx, id: undefined });
	assert.equal(result.success, true);
	assert.equal("id" in (result.data ?? {}), false);
});

test("categorySchema is representable as JSON schema", () => {
	assert.doesNotThrow(() => z.toJSONSchema(categorySchema));
});

test("category keys read as words (#65)", () => {
	assert.equal(categoryLabel("fast_food"), "Fast food");
	assert.equal(categoryLabel("delivery"), "Food delivery");
	assert.equal(categoryLabel("gift"), "Gift");
	assert.equal(categoryLabel("night_snacks"), "Night snacks");
	assert.equal(categoryWords("fast_food"), "fast food");
	assert.equal(categoryWords("Wolt"), "Wolt");
	assert.equal(categoryWords("late snacks"), "late snacks");
	assert.equal(
		readableKeys("Up to 8 000 Ft a week on fast_food"),
		"Up to 8 000 Ft a week on fast food",
	);
	assert.equal(readableKeys("No keys here"), "No keys here");
	assert.equal(sentenceCase("fast food went over"), "Fast food went over");
});
