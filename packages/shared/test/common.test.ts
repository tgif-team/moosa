import assert from "node:assert/strict";
import { test } from "node:test";
import {
	dateSchema,
	dateTimeSchema,
	idSchema,
	moneySchema,
} from "../src/index";

const ok = (
	s: { safeParse: (v: unknown) => { success: boolean } },
	v: unknown,
) => s.safeParse(v).success;

test("idSchema accepts guid-shaped seed ids", () => {
	assert.equal(ok(idSchema, "00000000-0000-0000-0000-000000000001"), true);
	assert.equal(ok(idSchema, "not-a-guid"), false);
});

test("dateTimeSchema accepts UTC Z only", () => {
	assert.equal(ok(dateTimeSchema, "2026-12-04T20:00:00Z"), true);
	assert.equal(ok(dateTimeSchema, "2026-12-04T20:00:00.123Z"), true);
	assert.equal(ok(dateTimeSchema, "2026-12-04T21:00:00+01:00"), false);
	assert.equal(ok(dateTimeSchema, new Date()), false);
});

test("dateSchema accepts YYYY-MM-DD", () => {
	assert.equal(ok(dateSchema, "2026-12-04"), true);
	assert.equal(ok(dateSchema, "2026-13-04"), false);
});

test("moneySchema takes decimal strings and ISO currency", () => {
	assert.equal(ok(moneySchema, { amount: "3490", currency: "HUF" }), true);
	assert.equal(ok(moneySchema, { amount: "3490.50", currency: "EUR" }), true);
	assert.equal(ok(moneySchema, { amount: 3490, currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "-5", currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "3,490", currency: "HUF" }), false);
	assert.equal(ok(moneySchema, { amount: "3490", currency: "huf" }), false);
});
