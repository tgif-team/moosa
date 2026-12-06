import assert from "node:assert/strict";
import { test } from "node:test";
import type { SplitOffer } from "@moosa/shared";
import { offerLines, purposeChanges, sharedLines } from "../lib/payments.ts";

const NB = " ";
const huf = (amount: string) => ({ amount, currency: "HUF" });

const uber: SplitOffer = {
	moneyInId: "00000000-0000-4000-8000-000000000001",
	transactionId: "00000000-0000-4000-8000-000000000002",
	part: "half",
	learned: true,
	yours: huf("2336"),
	purchase: {
		name: "Uber",
		paid: huf("4671"),
		occurredAt: "2026-12-04T12:00:00.000Z",
	},
	back: {
		from: "Anna Kovács",
		amount: huf("2335"),
		occurredAt: "2026-12-05T09:30:00.000Z",
	},
};

test("offerLines words the spec's Uber example", () => {
	assert.deepEqual(offerLines(uber), {
		title: "Uber · Friday",
		line: `4${NB}671${NB}Ft, and Anna Kovács sent you 2${NB}335${NB}Ft on Saturday.`,
		hint: "Like last time.",
		button: `Count my half: 2${NB}336${NB}Ft`,
	});
});

test("offerLines has no hint when not learned, and says part for a third", () => {
	assert.equal(offerLines({ ...uber, learned: false }).hint, null);
	assert.ok(
		offerLines({ ...uber, part: "third" }).button.startsWith("Count my part: "),
	);
});

test("sharedLines gives a bank repayment and a stated part in their two forms", () => {
	assert.deepEqual(
		sharedLines(
			{
				paid: huf("9000"),
				others: [
					{
						splitId: "00000000-0000-4000-8000-000000000003",
						amount: huf("3000"),
						from: "Anna Kovács",
						at: "2026-12-05T09:30:00.000Z",
					},
					{
						splitId: "00000000-0000-4000-8000-000000000004",
						amount: huf("3000"),
						from: null,
						at: null,
					},
				],
			},
			huf("3000"),
		),
		{
			head: `Your part: 3${NB}000${NB}Ft of 9${NB}000${NB}Ft`,
			rows: [
				`Anna Kovács paid back 3${NB}000${NB}Ft on 5 December 2026`,
				`3${NB}000${NB}Ft was someone else's part`,
			],
		},
	);
});

test("sharedLines says Someone for a repayment with no name", () => {
	assert.deepEqual(
		sharedLines(
			{
				paid: huf("4000"),
				others: [
					{
						splitId: "00000000-0000-4000-8000-000000000005",
						amount: huf("2000"),
						from: null,
						at: "2026-12-05T09:30:00.000Z",
					},
				],
			},
			huf("2000"),
		).rows,
		[`Someone paid back 2${NB}000${NB}Ft on 5 December 2026`],
	);
});

test("purposeChanges carries only what changed", () => {
	assert.deepEqual(
		purposeChanges(
			{ category: "shopping", note: null, group: null },
			{ category: "fitness", note: "protein", group: "" },
		),
		{ category: "fitness", note: "protein" },
	);
});

test("purposeChanges sends null for an emptied field and ignores spaces", () => {
	assert.deepEqual(
		purposeChanges(
			{ category: "fitness", note: "protein", group: "Ski trip" },
			{ category: "fitness", note: "  ", group: "Ski trip " },
		),
		{ note: null },
	);
	assert.deepEqual(
		purposeChanges(
			{ category: null, note: null, group: null },
			{ category: null, note: "", group: "" },
		),
		{},
	);
});
