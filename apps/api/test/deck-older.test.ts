import assert from "node:assert/strict";
import test from "node:test";
import type { PeriodRow } from "@moosa/shared";
import { pickOlder } from "../src/lib/deck/older";

const row = (id: string, over: Partial<PeriodRow> = {}): PeriodRow => ({
	id,
	kind: "purchase",
	title: id,
	detail: null,
	money: { amount: "1000.00", currency: "HUF" },
	date: "2026-11-20",
	time: "18:30",
	occurredAt: "2026-11-20T17:30:00.000Z",
	said: null,
	fixed: false,
	person: false,
	key: null,
	unknown: false,
	...over,
});

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

test("older purchases: pattern matches first, then the biggest, unanswered only (#265)", () => {
	const picked = pickOlder(
		{
			impulse: {
				total: { amount: "0", currency: "HUF" },
				rows: [
					{
						row: row(id(1)),
						source: "looks",
						reason: "Looks like your long Tuesdays",
					},
					{
						row: row(id(2), { said: "impulse" }),
						source: "said",
						reason: "You said",
					},
				],
			},
			biggest: [
				row(id(3)),
				row(id(1)),
				row(id(4), { said: "planned" }),
				row(id(5), { fixed: true }),
				row(id(6), { date: "2026-12-05" }),
			],
		} as never,
		"2026-12-04",
	);
	assert.deepEqual(
		picked.map((p) => [p.transactionId, p.reason]),
		[
			[id(1), "Looks like your long Tuesdays"],
			[id(3), null],
		],
	);
});
