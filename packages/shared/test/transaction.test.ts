import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
	CATEGORY_LABELS,
	CATEGORY_PRESETS,
	categoryLabel,
	categorySchema,
	categoryWords,
	createManualPurchaseSchema,
	createTransactionSchema,
	MANUAL_PURCHASE_MAX,
	manualPurchaseTimeError,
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

// #236: a purchase added by hand.
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const manual = {
	amount: "1290",
	what: "  Lunch at the canteen ",
	occurredAt: ago(60_000),
};

test("createManualPurchaseSchema parses a purchase and defaults to HUF", () => {
	const parsed = createManualPurchaseSchema.parse(manual);
	assert.equal(parsed.currency, "HUF");
	assert.equal(parsed.what, "Lunch at the canteen");
	assert.equal(parsed.dateOnly, undefined);
	assert.equal(parsed.kind, undefined);
});

test("createManualPurchaseSchema takes dateOnly and a kind", () => {
	const parsed = createManualPurchaseSchema.parse({
		...manual,
		dateOnly: true,
		kind: "needed",
		currency: "EUR",
	});
	assert.equal(parsed.dateOnly, true);
	assert.equal(parsed.kind, "needed");
	assert.equal(parsed.currency, "EUR");
});

test("createManualPurchaseSchema checks the amount", () => {
	const ok = (amount: string) =>
		createManualPurchaseSchema.safeParse({ ...manual, amount }).success;
	assert.equal(ok("0"), false);
	assert.equal(ok("0.00"), false);
	assert.equal(ok("-5"), false);
	assert.equal(ok("12abc"), false);
	assert.equal(ok("4 200"), false);
	assert.equal(ok("0.5"), true);
	assert.equal(ok("0.25"), true);
	assert.equal(ok("0.001"), false);
	assert.equal(ok(String(MANUAL_PURCHASE_MAX)), true);
	assert.equal(ok(String(MANUAL_PURCHASE_MAX + 1)), false);
});

test("createManualPurchaseSchema checks the words", () => {
	const ok = (what: string) =>
		createManualPurchaseSchema.safeParse({ ...manual, what }).success;
	assert.equal(ok("   "), false);
	assert.equal(ok("x".repeat(80)), true);
	assert.equal(ok("x".repeat(81)), false);
	assert.equal(ok(`  ${"x".repeat(80)}  `), true);
});

test("createManualPurchaseSchema checks the time", () => {
	const ok = (occurredAt: string) =>
		createManualPurchaseSchema.safeParse({ ...manual, occurredAt }).success;
	assert.equal(ok("yesterday"), false);
	assert.equal(ok(ago(-60_000)), true, "a minute of clock skew is fine");
	assert.equal(ok(ago(-10 * 60_000)), false);
	assert.equal(ok(ago(29 * 86_400_000)), true);
	assert.equal(ok(ago(31 * 86_400_000)), false);
});

test("createManualPurchaseSchema rejects unknown fields and kinds", () => {
	assert.equal(
		createManualPurchaseSchema.safeParse({ ...manual, source: "bank" }).success,
		false,
	);
	assert.equal(
		createManualPurchaseSchema.safeParse({ ...manual, kind: "guilty" }).success,
		false,
	);
});

test("manualPurchaseTimeError names the problem", () => {
	const now = new Date("2026-12-06T12:00:00Z");
	assert.equal(manualPurchaseTimeError("2026-12-06T12:01:59Z", now), null);
	assert.match(
		manualPurchaseTimeError("2026-12-06T12:03:00Z", now) ?? "",
		/future/,
	);
	assert.equal(manualPurchaseTimeError("2026-11-06T12:00:00Z", now), null);
	assert.match(
		manualPurchaseTimeError("2026-11-06T11:59:00Z", now) ?? "",
		/30 days/,
	);
	assert.match(manualPurchaseTimeError("nope", now) ?? "", /ISO/);
});
