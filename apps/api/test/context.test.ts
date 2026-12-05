import assert from "node:assert/strict";
import { test } from "node:test";
import { contextSnapshotSchema } from "@moosa/shared";
import { buildContext } from "../src/lib/context";
import { parseNotification } from "../src/lib/notification";

const at = (iso: string) => new Date(iso);
const tx = (id: string, category: string, time: string) => ({
	id: `00000000-0000-0000-0000-00000000000${id}`,
	category,
	occurredAt: at(time),
});
const lecture = {
	kind: "class" as const,
	startsAt: at("2026-12-01T07:00:00Z"),
	endsAt: at("2026-12-01T16:00:00Z"),
};
const burger = {
	...tx("1", "fast_food", "2026-12-01T16:20:00Z"),
	locationType: "other" as const,
};
const empty = { events: [], workouts: [], transactions: [] };

test("long day with only a coffee before", () => {
	const c = buildContext({
		transaction: burger,
		events: [lecture],
		workouts: [],
		transactions: [tx("2", "coffee", "2026-12-01T06:30:00Z"), burger],
	});
	contextSnapshotSchema.parse(c);
	assert.equal(c.hoursBooked, 9);
	assert.equal(c.lastEventEnd, "2026-12-01T16:00:00.000Z");
	assert.equal(c.hoursSinceLastFoodPurchase, null);
	assert.equal(c.weekday, "tue");
	assert.equal(c.timeOfDay, "evening");
});

test("gym day and earlier food", () => {
	const c = buildContext({
		...empty,
		transaction: burger,
		workouts: [{ startedAt: at("2026-12-01T10:00:00Z") }],
		transactions: [tx("2", "canteen", "2026-12-01T12:20:00Z")],
	});
	assert.equal(c.workoutToday, true);
	assert.equal(c.hoursSinceLastFoodPurchase, 4);
});

test("late night before a deadline", () => {
	const c = buildContext({
		...empty,
		transaction: { ...burger, occurredAt: at("2026-12-01T22:30:00Z") },
		events: [
			{ ...lecture, kind: "deadline", startsAt: at("2026-12-02T22:59:00Z") },
		],
	});
	assert.equal(c.timeOfDay, "night");
	assert.equal(c.deadlineWithin48h, true);
	assert.equal(c.hoursBooked, 0);
	assert.equal(c.lastEventEnd, null);
});

test("parses notification formats", () => {
	assert.deepEqual(parseNotification("Paid 3 490 Ft at Burger King"), {
		amount: "3490",
		currency: "HUF",
		merchantRaw: "Burger King",
		merchantName: "Burger King",
		category: "fast_food",
	});
	assert.deepEqual(
		parseNotification(
			"Sikeres vásárlás!\n-1 140 Ft értékben sikeresen vásároltál a N&T SZUPER DISZKONT kereskedőnél.",
		),
		{
			amount: "1140",
			currency: "HUF",
			merchantRaw: "N&T SZUPER DISZKONT",
			merchantName: null,
			category: null,
		},
	);
	const online = parseNotification(
		"-102,30 EUR értékben sikeresen vásároltál a(z) ANTHROPIC* CLAUDE SUB webshopjában.",
	);
	assert.equal(online?.amount, "102.30");
	assert.equal(online?.currency, "EUR");
	assert.equal(online?.merchantRaw, "ANTHROPIC* CLAUDE SUB");
	assert.equal(
		parseNotification(
			"-500 Ft értékben sikeresen vásároltál az ALDI kereskedőnél.",
		)?.merchantName,
		"Aldi",
	);
	assert.equal(
		parseNotification(
			"-900 Ft értékben sikeresen vásároltál a NEMZETI DOHANYBOLT kereskedőnél.",
		)?.category,
		null,
	);
	assert.equal(
		parseNotification(
			"-9999999999999999 Ft értékben sikeresen vásároltál a X kereskedőnél.",
		),
		null,
	);
	assert.equal(parseNotification("🎉 +120 000 Ft, PÁSZTOR CSABA"), null);
	assert.equal(parseNotification("Your code is 123456"), null);
});

test("a date-only purchase gets no time of day and no hours since food", () => {
	const c = buildContext({
		transaction: { ...burger, dateOnly: true },
		events: [lecture],
		workouts: [],
		transactions: [tx("2", "groceries", "2026-12-01T06:30:00Z"), burger],
	});
	contextSnapshotSchema.parse(c);
	assert.equal(c.timeOfDay, null);
	assert.equal(c.hoursSinceLastFoodPurchase, null);
	assert.equal(c.hoursBooked, 9, "day-level facts stay");
});

test("food with only a date makes the hours since food unknown", () => {
	const c = buildContext({
		transaction: burger,
		...empty,
		transactions: [
			{ ...tx("2", "groceries", "2026-12-01T11:00:00Z"), dateOnly: true },
			burger,
		],
	});
	assert.equal(c.timeOfDay, "evening");
	assert.equal(c.hoursSinceLastFoodPurchase, null);
});
