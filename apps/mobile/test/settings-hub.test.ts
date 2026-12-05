import assert from "node:assert/strict";
import { test } from "node:test";
import type { BankConnection } from "@moosa/shared";
import {
	activitiesDetail,
	addOwnChip,
	canDeleteGoal,
	connectedCount,
	connectionsDetail,
	goalsDetail,
	initials,
	usualMonthDetail,
} from "../lib/settings-hub.ts";

const bank = (status: "active" | "expired"): BankConnection => ({
	id: "00000000-0000-4000-8000-000000000001",
	bank: "OTP Bank",
	country: "HU",
	status,
	validUntil: "2027-03-01T10:00:00Z",
	lastSyncedAt: null,
	accounts: [],
});

test("settings: initials come from the first and last word of the name", () => {
	assert.equal(initials("Máté Auer", null), "MA");
	assert.equal(initials("Márton Kertai", null), "MK");
	assert.equal(initials("  anna   maria  kiss ", null), "AK");
	assert.equal(initials("Mate", null), "M");
});

test("settings: initials fall back to the email, then a question mark", () => {
	assert.equal(initials("", "mate@moosa.app"), "M");
	assert.equal(initials(null, "  zoli@moosa.app"), "Z");
	assert.equal(initials(undefined, undefined), "?");
	assert.equal(initials("  ", ""), "?");
});

test("settings: goals detail counts goals", () => {
	assert.equal(goalsDetail(0), "No goals yet");
	assert.equal(goalsDetail(1), "1 goal");
	assert.equal(goalsDetail(3), "3 goals");
});

test("settings: the last goal cannot be deleted", () => {
	assert.equal(canDeleteGoal(1), false);
	assert.equal(canDeleteGoal(2), true);
});

test("settings: usual month joins both answers, or shows the one given", () => {
	assert.equal(
		usualMonthDetail("150k_250k", "a_bit_left"),
		"150–250k Ft, a bit left",
	);
	assert.equal(usualMonthDetail("150k_250k", null), "150–250k Ft");
	assert.equal(usualMonthDetail(null, "a_bit_left"), "A bit left");
	assert.equal(usualMonthDetail(null, null), "Not answered");
});

test("settings: activities show two chips, then a count", () => {
	assert.equal(activitiesDetail(["Studying"], ""), "Studying");
	assert.equal(
		activitiesDetail(["Studying", "Football"], ""),
		"Studying, Football",
	);
	assert.equal(
		activitiesDetail(["Studying", "Football", "Gym", "Work"], ""),
		"Studying, Football and 2 more",
	);
	assert.equal(activitiesDetail([], "I climb"), "Your own words");
	assert.equal(activitiesDetail([], "  "), "Not answered");
});

test("settings: connections count what is connected", () => {
	assert.equal(
		connectionsDetail({ bank: [bank("active")], calendars: 0, pause: false }),
		"1 of 3 connected",
	);
	assert.equal(
		connectionsDetail({ bank: [bank("expired")], calendars: 0, pause: false }),
		"0 of 3 connected",
	);
	assert.equal(
		connectionsDetail({ bank: [], calendars: 2, pause: true }),
		"2 of 3 connected",
	);
	assert.equal(
		connectionsDetail({ bank: null, calendars: 1, pause: true }),
		"2 of 2 connected",
	);
});

test("settings: connectedCount counts the bank, calendar and pause", () => {
	assert.equal(connectedCount({ bank: null, calendars: 0, pause: false }), 0);
	assert.equal(
		connectedCount({ bank: [bank("expired")], calendars: 0, pause: false }),
		0,
	);
	assert.equal(
		connectedCount({ bank: [bank("active")], calendars: 2, pause: false }),
		2,
	);
	assert.equal(connectedCount({ bank: null, calendars: 1, pause: true }), 2);
});

test("add your own: the words become a chip at the end of the list", () => {
	assert.deepEqual(addOwnChip(["Studying"], "  Climbing  "), {
		chips: ["Studying", "Climbing"],
		error: null,
	});
});

test("add your own: nothing typed changes nothing", () => {
	assert.deepEqual(addOwnChip(["Studying"], "   "), {
		chips: ["Studying"],
		error: null,
	});
});

test("add your own: a chip already in the list is not added twice", () => {
	assert.deepEqual(addOwnChip(["Studying"], "studying"), {
		chips: ["Studying"],
		error: null,
	});
});

test("add your own: too long says so and keeps the list", () => {
	const res = addOwnChip(["Studying"], "x".repeat(41));
	assert.deepEqual(res.chips, ["Studying"]);
	assert.equal(res.error, "Keep it to 40 characters or fewer.");
});

test("add your own: a full list says so and keeps the list", () => {
	const full = Array.from({ length: 20 }, (_, i) => `Thing ${i}`);
	const res = addOwnChip(full, "Climbing");
	assert.deepEqual(res.chips, full);
	assert.equal(res.error, "You can pick up to 20. Take one off first.");
});
