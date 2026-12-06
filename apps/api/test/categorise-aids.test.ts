import assert from "node:assert/strict";
import { test } from "node:test";
import { type AidRow, aidsFor, placeOf } from "../src/lib/categorise/aids";
import { keyOf } from "../src/lib/categorise/names";

test("placeOf reads a city and district from the raw text", () => {
	assert.equal(placeOf("SUMUP *KJ BUDAPEST 07"), "Budapest VII");
	assert.equal(placeOf("BP VII KER"), "Budapest VII");
	assert.equal(placeOf("CAFE BUDAPEST"), "Budapest");
	assert.equal(placeOf("SHOP PECS"), "Pécs");
	assert.equal(placeOf("LIDL"), null);
});

const KEY = keyOf({ merchantName: null, merchantRaw: "ANNA SHOP" });

const row = (
	id: string,
	merchantRaw: string,
	iso: string,
	dateOnly = false,
	source = "bank",
): AidRow => ({
	id,
	merchantName: null,
	merchantRaw,
	amount: "-3000",
	currency: "HUF",
	occurredAt: new Date(iso),
	dateOnly,
	source,
});

test("a date-only purchase gets the whole local day", () => {
	const rows = [
		row("a", "ANNA SHOP", "2026-11-28T00:00:00+01:00", true),
		row("w", "WOLT", "2026-11-28T13:00:00+01:00"),
		row("b", "BOLT", "2026-11-28T22:00:00+01:00"),
		row("x", "OTHER", "2026-11-27T13:00:00+01:00"),
	];
	const events = [
		{
			title: "Anna's birthday",
			startsAt: new Date("2026-11-28T20:00:00+01:00"),
			endsAt: new Date("2026-11-28T23:00:00+01:00"),
		},
		{
			title: "Yesterday",
			startsAt: new Date("2026-11-27T20:00:00+01:00"),
			endsAt: new Date("2026-11-27T23:00:00+01:00"),
		},
	];
	const [aid] = aidsFor(KEY, rows, events);
	assert.equal(aid?.dateOnly, true);
	assert.deepEqual(
		aid?.events.map((e) => e.title),
		["Anna's birthday"],
	);
	assert.deepEqual(
		aid?.nearby.map((n) => n.merchant),
		["BOLT", "WOLT"],
	);
});

test("a timed purchase ignores a far event and far rows", () => {
	const rows = [
		row("a", "ANNA SHOP", "2026-11-28T12:00:00+01:00"),
		row("w", "WOLT", "2026-11-28T13:00:00+01:00"),
		row("b", "BOLT", "2026-11-28T22:00:00+01:00"),
	];
	const events = [
		{
			title: "Party",
			startsAt: new Date("2026-11-28T20:00:00+01:00"),
			endsAt: new Date("2026-11-28T23:00:00+01:00"),
		},
	];
	const [aid] = aidsFor(KEY, rows, events);
	assert.deepEqual(aid?.events, []);
	assert.deepEqual(
		aid?.nearby.map((n) => n.merchant),
		["WOLT"],
	);
});

test("at most three purchases, newest first", () => {
	const rows = [1, 2, 3, 4].map((d) =>
		row(`p${d}`, "ANNA SHOP", `2026-11-0${d}T12:00:00+01:00`),
	);
	const aids = aidsFor(KEY, rows, []);
	assert.equal(aids.length, 3);
	assert.equal(aids[0]?.occurredAt, "2026-11-04T11:00:00.000Z");
});
