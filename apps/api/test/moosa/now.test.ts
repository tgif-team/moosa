import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal } from "@moosa/shared";
import { type NowInput, summarizeNow } from "../../src/lib/moosa/now";

const at = new Date("2026-12-01T17:15:00+01:00");
const dayOffsets = [-35, -28, -21, -14, -7, 0];

function localDate(offset: number) {
	const d = new Date(Date.UTC(2026, 11, 1 + offset));
	return d.toISOString().slice(0, 10);
}

function zone(date: string) {
	return date < "2026-10-25" ? "+02:00" : "+01:00";
}

function t(date: string, time: string) {
	return new Date(`${date}T${time}:00${zone(date)}`);
}

function classes(date: string): NowInput["events"] {
	return [
		["08:00", "11:10"],
		["11:40", "14:50"],
		["15:20", "17:00"],
	].map(([s, e]) => ({
		kind: "class" as const,
		startsAt: t(date, s),
		endsAt: t(date, e),
	}));
}

function buy(
	id: string,
	date: string,
	time: string,
	category: string,
	amount = "-1500.00",
	fixedCost = false,
): NowInput["transactions"][number] {
	return {
		id,
		category,
		occurredAt: t(date, time),
		amount,
		currency: "HUF",
		fixedCost,
	};
}

function fixture(): NowInput {
	const events: NowInput["events"] = [];
	const transactions: NowInput["transactions"] = [];
	for (const [i, offset] of dayOffsets.entries()) {
		const date = localDate(offset);
		events.push(...classes(date));
		if (offset === 0) transactions.push(buy("own", date, "17:24", "fast_food"));
		else if (i === 0)
			transactions.push(buy(`p${i}`, date, "18:05", "groceries"));
		else transactions.push(buy(`p${i}`, date, "17:24", "fast_food"));
	}
	return { goals: [], transactions, events, workouts: [], nudgesToday: 0 };
}

test("similar long Tuesdays", () => {
	const now = summarizeNow(fixture(), at);
	assert.deepEqual(now.similar, {
		matched: 4,
		of: 5,
		outcome: "fast_food",
		label: "4 of your last 5 long Tuesdays",
		longDay: true,
	});
});

test("rows at or after at are ignored", () => {
	const input = fixture();
	const now = summarizeNow(input, at);
	assert.equal(now.context.hoursSinceLastFoodPurchase, 167.9);
	assert.equal(now.spentToday, null);
});

test("spentToday sums earlier non-fixed purchases", () => {
	const input = fixture();
	const date = localDate(0);
	input.transactions.push(
		buy("a", date, "09:00", "coffee", "-1200.00"),
		buy("b", date, "12:00", "groceries", "850.00"),
		buy("c", date, "10:00", "rent", "-90000.00", true),
	);
	assert.deepEqual(summarizeNow(input, at).spentToday, {
		amount: "2050.00",
		currency: "HUF",
	});
});

test("no history gives of 0 and null label", () => {
	const sat = new Date("2026-12-05T11:00:00+01:00");
	const now = summarizeNow(fixture(), sat);
	assert.equal(now.similar.of, 0);
	assert.equal(now.similar.label, null);
});

test("output carries no event titles and maps goals", () => {
	const input = fixture();
	input.goals = [
		{
			id: "11111111-1111-4111-8111-111111111111",
			type: "swap",
			originalWords: "less fast food",
			situation: "s",
			avoid: "a",
			prefer: "p",
		} as Goal,
	];
	const out = summarizeNow(input, at);
	assert.deepEqual(out.goals, [
		{
			id: "11111111-1111-4111-8111-111111111111",
			type: "swap",
			words: "less fast food",
		},
	]);
	assert.ok(!JSON.stringify(out).includes("title"));
});
