import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal } from "@moosa/shared";
import { savingFor } from "../src/lib/categorise/savings";

const SKI = "00000000-0000-4000-9000-000000000001";
const LAPTOP = "00000000-0000-4000-9000-000000000002";

const goal = (id: string, extra: Partial<Goal> = {}) =>
	({
		id,
		type: "save_toward",
		originalWords: "save",
		target: { amount: "200000", currency: "HUF" },
		by: "2026-12-31",
		...extra,
	}) as Goal;

const move = (key: string, day: string, cents: number, currency = "HUF") => ({
	key,
	day,
	cents,
	currency,
});

test("saved counts net of withdrawals and ignores another currency", () => {
	const r = savingFor(
		[goal(SKI)],
		{
			moves: [
				move("vault", "2026-11-10", 5_000_000),
				move("vault", "2026-11-20", 7_000_000),
				move("vault", "2026-11-25", -2_000_000),
				move("vault", "2026-11-26", 40_000, "EUR"),
			],
			goalOf: new Map(),
			startOf: new Map([[SKI, "2026-11-01"]]),
		},
		"2026-12-06",
	);
	assert.deepEqual(r[SKI], { saved: "100000.00", from: "2026-11-01" });
});

test("with two goals only mapped keys count", () => {
	const r = savingFor(
		[goal(SKI), goal(LAPTOP)],
		{
			moves: [
				move("ski", "2026-11-10", 100_000),
				move("laptopvault", "2026-11-10", 900_000),
			],
			goalOf: new Map([["ski", SKI]]),
			startOf: new Map([
				[SKI, "2026-11-01"],
				[LAPTOP, "2026-11-01"],
			]),
		},
		"2026-12-06",
	);
	assert.equal(r[SKI]?.saved, "1000.00");
	assert.equal(r[LAPTOP]?.saved, "0.00");
});

test("a repeating goal counts from the day after the previous due date", () => {
	const r = savingFor(
		[goal(SKI, { by: "2026-12-03", every: "week" })],
		{ moves: [], goalOf: new Map(), startOf: new Map() },
		"2026-12-06",
	);
	assert.equal(r[SKI]?.from, "2026-12-04");
});

test("a goal with only other-currency moves gets no entry", () => {
	const r = savingFor(
		[goal(SKI)],
		{
			moves: [move("vault", "2026-11-26", 40_000, "EUR")],
			goalOf: new Map(),
			startOf: new Map([[SKI, "2026-11-01"]]),
		},
		"2026-12-06",
	);
	assert.equal(r[SKI], undefined);
});
