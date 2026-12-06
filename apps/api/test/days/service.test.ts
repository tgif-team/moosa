// "Your days" paging (#268): days ahead, the window each page loads,
// firstDay and `more`. No database: every source is a fake.
import assert from "node:assert/strict";
import { test } from "node:test";
import { daysResponseSchema } from "@moosa/shared";
import type { StoredPlan } from "../../src/lib/days/compose";
import { makeDaysService } from "../../src/lib/days/service";
import type { RawWindow } from "../../src/lib/review/load";

// Sunday 6 December 2026, 19:00 in Budapest.
const now = new Date("2026-12-06T18:00:00Z");
const at = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

function make(plans = new Map<string, StoredPlan>(), first = "2026-01-10") {
	const loads: [string, string][] = [];
	const raw = (): RawWindow => ({
		transactions: [],
		events: [
			{
				id: "10000000-0000-4000-8000-000000000001",
				kind: "class",
				title: "Gym",
				startsAt: at("2026-12-08", "07:00"),
				endsAt: at("2026-12-08", "08:00"),
			},
		],
		workouts: [],
		goals: [],
		reflections: [],
	});
	const service = makeDaysService({
		loadRaw: async (_u, from, to) => {
			loads.push([from, to]);
			return raw();
		},
		patterns: { list: async () => ({ patterns: [], learning: false }) },
		counts: async () => [],
		firstDay: async () => first,
		plans: async () => plans,
		sourced: async (_u, events) => events,
		now: () => now,
	});
	return { service, loads };
}

test("days ahead: `to` past today + 7 is clamped; ahead days carry a live plan", async () => {
	const { service, loads } = make();
	const res = await service.days("u", { to: "2027-01-31", count: 10 });
	daysResponseSchema.parse(res);
	assert.equal(res.days[0]?.date, "2026-12-13");
	assert.equal(res.days.at(-1)?.date, "2026-12-04");
	assert.deepEqual(loads, [["2026-12-04", "2026-12-13"]]);
	const tue = res.days.find((d) => d.date === "2026-12-08");
	assert.equal(tue?.plan?.set, false);
	assert.equal(tue?.plan?.items, 1);
	assert.equal(tue?.events[0]?.yours, false);
	// Today has a live plan; a past day without a plan has none.
	assert.ok(res.days.find((d) => d.date === "2026-12-06")?.plan);
	assert.equal(res.days.find((d) => d.date === "2026-12-05")?.plan, null);
});

test("default page ends today, as before", async () => {
	const { service } = make();
	const res = await service.days("u", { count: 14 });
	assert.equal(res.days[0]?.date, "2026-12-06");
	assert.equal(res.days.length, 14);
});

test("an old page loads only itself; firstDay and more", async () => {
	const { service, loads } = make();
	const res = await service.days("u", { to: "2026-03-31", count: 31 });
	assert.deepEqual(loads, [["2026-03-01", "2026-03-31"]]);
	assert.deepEqual(res.comparisons, []);
	assert.equal(res.firstDay, "2026-01-10");
	assert.equal(res.more, true);

	const end = await make().service.days("u", { to: "2026-01-20", count: 31 });
	assert.equal(end.more, false);
	const none = await make(new Map(), null as never).service.days("u", {
		count: 3,
	});
	assert.equal(none.more, false);
	assert.equal(none.firstDay, null);
});

test("a recent page still loads up to today for the comparisons", async () => {
	const { service, loads } = make();
	await service.days("u", { to: "2026-11-20", count: 7 });
	assert.deepEqual(loads, [["2026-11-14", "2026-12-06"]]);
});

test("a past day with a set plan carries its summary", async () => {
	const plans = new Map<string, StoredPlan>([
		[
			"2026-12-01",
			{
				id: "p",
				suggestion: null,
				intentions: [],
				rest: "2000",
				currency: "HUF",
				items: [
					{
						id: "i",
						eventId: null,
						title: "Cinema",
						startMin: null,
						endMin: null,
						estimate: {
							usual: null,
							low: null,
							high: null,
							basis: 0,
							extra: null,
							line: "x",
						},
						expected: "3000",
						active: true,
					},
				],
			},
		],
	]);
	const res = await make(plans).service.days("u", {
		to: "2026-12-02",
		count: 3,
	});
	assert.deepEqual(res.days.find((d) => d.date === "2026-12-01")?.plan, {
		set: true,
		items: 1,
		expected: { amount: "5000", currency: "HUF" },
	});
});
