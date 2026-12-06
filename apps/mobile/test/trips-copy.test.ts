import assert from "node:assert/strict";
import { test } from "node:test";
import type { TripSummary } from "@moosa/shared";
import {
	biggestGap,
	bucketLine,
	bucketPace,
	costLabel,
	daysTrips,
	monthLine,
	offerLine,
	share,
	spentLine,
	todayTrip,
	tripDates,
	tripSpan,
	tripWhen,
} from "../lib/trips-copy";

const sp = (s: string) => s.replace(/\s/gu, " ");

const trip = (over: Partial<TripSummary> = {}): TripSummary => ({
	id: "00000000-0000-4000-8000-000000000001",
	title: "Skiing in Jasná",
	kind: "ski",
	from: "2027-01-15",
	to: "2027-01-17",
	days: 3,
	nights: 2,
	currency: "HUF",
	phase: "ahead",
	daysAway: 40,
	forecast: 99_000,
	spent: 0,
	bucket: null,
	...over,
});

test("dates read as one span", () => {
	assert.equal(tripDates("2027-01-15", "2027-01-17"), "Fri 15 – Sun 17 Jan");
	assert.equal(tripDates("2027-01-30", "2027-02-01"), "Sat 30 Jan – Mon 1 Feb");
	assert.equal(tripDates("2027-01-15", "2027-01-15"), "Fri 15 Jan");
	assert.equal(tripSpan(trip()), "Fri 15 – Sun 17 Jan · 3 days");
});

test("when: ahead, on and after", () => {
	assert.equal(tripWhen(trip(), "2026-12-06"), "In 40 days");
	assert.equal(tripWhen(trip({ daysAway: 1 }), "2027-01-14"), "Tomorrow");
	assert.equal(
		tripWhen(trip({ phase: "on", daysAway: 0 }), "2027-01-16"),
		"Day 2 of 3",
	);
	assert.equal(tripWhen(trip({ phase: "after", daysAway: 0 }), "x"), "Ended");
});

test("money lines", () => {
	const bucket = {
		goalId: "g",
		target: 99_000,
		putAside: 31_000,
		perDay: 1_700,
		onTrack: true,
	};
	assert.equal(sp(bucketLine(bucket, "HUF")), "31 000 Ft put aside · on track");
	assert.equal(
		sp(spentLine(57_000, 99_000, "HUF")),
		"Spent 57 000 of 99 000 Ft",
	);
	assert.equal(
		sp(offerLine(2_500, "2027-01-15", "HUF")),
		"Put aside 2 500 Ft a day until 15 Jan?",
	);
});

test("the month, kindly when it doesn't fit", () => {
	const m = {
		before: 4_100,
		after: 1_600,
		until: "2026-12-10T00:00:00.000Z",
		untilPayday: true,
		goals: [],
	};
	assert.equal(
		sp(monthLine(m, "HUF")),
		"Safe to spend 4 100 → 1 600 Ft a day until payday",
	);
	assert.equal(
		monthLine({ ...m, after: -200, untilPayday: false }, "HUF"),
		"This would take more than is left before the month ends.",
	);
});

test("which trips get a card", () => {
	const ended = trip({ id: "e", phase: "after", to: "2026-11-15" });
	const old = trip({ id: "o", phase: "after", to: "2026-10-01" });
	const soon = trip({ id: "s", daysAway: 5 });
	const far = trip({ id: "f", daysAway: 40 });
	const { coming, last } = daysTrips([soon, far, ended, old], "2026-12-06");
	assert.deepEqual(
		coming.map((t) => t.id),
		["s", "f"],
	);
	assert.equal(last?.id, "e");
	assert.equal(daysTrips([old], "2026-12-06").last, null);
	assert.equal(todayTrip([far])?.id, undefined);
	assert.equal(todayTrip([far, soon])?.id, "s");
});

test("gaps and shares", () => {
	assert.equal(
		biggestGap([
			{ key: "stay", label: "Stay", forecast: 30_000, actual: 31_000 },
			{ key: "food", label: "Food", forecast: 20_000, actual: 34_000 },
		]),
		"food",
	);
	assert.equal(share(0, 0), 0);
	assert.equal(share(150, 100), 1);
});

test("a bucket with nothing in yet is just started", () => {
	const b = {
		goalId: "g",
		target: 99_000,
		putAside: 0,
		perDay: 2_500,
		onTrack: true,
	};
	assert.equal(bucketPace(b), "just started");
	assert.equal(sp(bucketLine(b, "HUF")), "0 Ft put aside · just started");
	assert.equal(bucketPace({ ...b, putAside: 1_000 }), "on track");
	assert.equal(bucketPace({ ...b, putAside: 99_000 }), "all there");
});

test("the hero label follows the trip", () => {
	assert.equal(costLabel("ahead"), "Could cost about");
	assert.equal(costLabel("on"), "Spent so far");
	assert.equal(costLabel("after"), "It cost");
});

test("a bucket that doesn't fit before payday is offered as 'Start it anyway'", async () => {
	const { offerTooBig, tripCopy } = await import("../lib/trips-copy");
	assert.equal(offerTooBig(null), false);
	assert.equal(offerTooBig({ after: 1_511 }), false);
	assert.equal(offerTooBig({ after: 0 }), false);
	assert.equal(offerTooBig({ after: -200 }), true);
	assert.equal(tripCopy.startAnyway, "Start it anyway");
	assert.equal(tripCopy.makeItFit, "Or cut a line above to make it fit.");
});
