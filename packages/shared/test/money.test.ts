import assert from "node:assert/strict";
import { test } from "node:test";
import {
	counterpartyAskSchema,
	goalCheckInSchema,
	INCOME_LABELS,
	memoryAidsSchema,
	saysNotKnown,
} from "../src/index";

const ask = {
	key: "kovacs",
	direction: "out",
	name: "Kovacs",
	count: 2,
	total: { amount: "5000.00", currency: "HUF" },
	lastAt: "2026-12-01T16:40:00Z",
};

test("counterpartyAskSchema requires a guess, which may be null", () => {
	const guess = { category: "bars", why: "3 of your last 4 Fridays" };
	assert.deepEqual(counterpartyAskSchema.parse({ ...ask, guess }).guess, guess);
	assert.equal(
		counterpartyAskSchema.parse({ ...ask, guess: null }).guess,
		null,
	);
	assert.throws(() => counterpartyAskSchema.parse(ask));
});

test("save_toward check-in accepts saved and a tracked status", () => {
	const parsed = goalCheckInSchema.parse({
		type: "save_toward",
		goalId: "00000000-0000-0000-0000-000000000001",
		label: "Trip",
		target: { amount: "300000.00", currency: "HUF" },
		by: "2027-03-01",
		daysLeft: 80,
		perDayNeeded: { amount: "3750.00", currency: "HUF" },
		status: "on_track",
		saved: { amount: "120000.00", currency: "HUF" },
	});
	assert.equal(parsed.type, "save_toward");
});

test("memoryAidsSchema accepts no purchases", () => {
	assert.deepEqual(memoryAidsSchema.parse({ purchases: [] }), {
		purchases: [],
	});
});

test("INCOME_LABELS knows savings", () => {
	assert.equal(INCOME_LABELS.from_savings, "From your savings");
});

test("saysNotKnown: bare not-knowing phrases only", () => {
	for (const s of [
		"i dont know what this is",
		"I don't know",
		"idk",
		"No idea.",
		"nem tudom",
		"fogalmam sincs",
		"not sure what this was",
	])
		assert.equal(saysNotKnown(s), true, s);
	for (const s of [
		"not sure, maybe the ski trip",
		"dinner with Anna",
		"",
		null,
	])
		assert.equal(saysNotKnown(s), false, String(s));
});
