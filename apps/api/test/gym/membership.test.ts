import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGymMembership } from "@moosa/db";
import {
	findGymMembership,
	type MembershipPurchase,
} from "../../src/lib/gym/membership";

const NOW = new Date("2026-12-05T18:00:00Z");

const pay = (
	date: string,
	amount: string,
	merchantName: string | null,
	extra: Partial<MembershipPurchase> = {},
): MembershipPurchase => ({
	amount,
	currency: "HUF",
	merchantName,
	merchantRaw: (merchantName ?? "POS 0042").toUpperCase(),
	category: null,
	occurredAt: new Date(`${date}T08:00:00Z`),
	...extra,
});

test("a gym paid monthly, twice, is a membership with its usual cost", () => {
	const r = findGymMembership(
		[
			pay("2026-10-30", "12990", "Corvin Fitness"),
			pay("2026-11-30", "12990", "Corvin Fitness"),
			pay("2026-11-30", "2400", "Burger King"),
		],
		NOW,
	);
	assert.deepEqual(r, {
		potentiallyTrains: true,
		merchant: "Corvin Fitness",
		monthlyCost: { amount: "12990", currency: "HUF" },
	});
});

test("one payment is not enough", () => {
	const r = findGymMembership(
		[pay("2026-11-30", "12990", "Corvin Fitness")],
		NOW,
	);
	assert.equal(r.potentiallyTrains, false);
	assert.equal(r.monthlyCost, null);
});

test("a monthly bill without gym words is not a gym", () => {
	const r = findGymMembership(
		[
			pay("2026-10-30", "3490", "Netflix"),
			pay("2026-11-30", "3490", "Netflix"),
		],
		NOW,
	);
	assert.equal(r.potentiallyTrains, false);
});

test("gym words in Hungarian, with accents, and a gym category count", () => {
	const hu = findGymMembership(
		[
			pay("2026-10-28", "9900", "Edzőterem Kft"),
			pay("2026-11-27", "9900", "Edzőterem Kft"),
		],
		NOW,
	);
	assert.equal(hu.potentiallyTrains, true);
	const byCategory = findGymMembership(
		[
			pay("2026-10-28", "15000", "Body Club", { category: "Fitness" }),
			pay("2026-11-28", "15000", "Body Club", { category: "Fitness" }),
		],
		NOW,
	);
	assert.equal(byCategory.potentiallyTrains, true);
});

test("payments that are not roughly monthly are not a membership", () => {
	const weekly = findGymMembership(
		[
			pay("2026-11-02", "2500", "Gym day pass"),
			pay("2026-11-09", "2500", "Gym day pass"),
			pay("2026-11-16", "2500", "Gym day pass"),
		],
		NOW,
	);
	assert.equal(weekly.potentiallyTrains, false);
	const farApart = findGymMembership(
		[
			pay("2026-08-30", "12990", "Corvin Fitness"),
			pay("2026-11-30", "12990", "Corvin Fitness"),
		],
		NOW,
	);
	assert.equal(farApart.potentiallyTrains, false);
});

test("a protein shake at the gym bar between payments does not break the month", () => {
	const r = findGymMembership(
		[
			pay("2026-10-30", "12990", "Corvin Fitness"),
			pay("2026-11-12", "1800", "Corvin Fitness"),
			pay("2026-11-30", "12990", "Corvin Fitness"),
		],
		NOW,
	);
	assert.equal(r.potentiallyTrains, true);
	assert.deepEqual(r.monthlyCost, { amount: "12990", currency: "HUF" });
});

test("a lapsed membership (last paid two months ago) no longer counts", () => {
	const r = findGymMembership(
		[
			pay("2026-08-30", "12990", "Corvin Fitness"),
			pay("2026-09-29", "12990", "Corvin Fitness"),
		],
		NOW,
	);
	assert.equal(r.potentiallyTrains, false);
});

test("the price moving a lot is not one membership", () => {
	const r = findGymMembership(
		[
			pay("2026-10-30", "4000", "Gym shop"),
			pay("2026-11-30", "19000", "Gym shop"),
		],
		NOW,
	);
	assert.equal(r.potentiallyTrains, false);
});

test("refund-style negative amounts are read by size", () => {
	const r = findGymMembership(
		[
			pay("2026-10-30", "-12990", "Corvin Fitness"),
			pay("2026-11-30", "-12990", "Corvin Fitness"),
		],
		NOW,
	);
	assert.equal(r.potentiallyTrains, true);
});

test("the seeded persona's membership is found on any day", () => {
	for (const day of ["2026-01-03", "2026-03-31", "2026-12-05", "2026-07-29"]) {
		const now = new Date(`${day}T17:00:00Z`);
		const rows = buildGymMembership(now).map((t) => ({
			amount: t.money.amount,
			currency: t.money.currency,
			merchantName: t.merchantName,
			merchantRaw: t.merchantRaw,
			category: t.category,
			occurredAt: new Date(t.occurredAt),
		}));
		assert.equal(findGymMembership(rows, now).potentiallyTrains, true, day);
	}
});
