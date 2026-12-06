import assert from "node:assert/strict";
import { test } from "node:test";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { whyToSort, choicesOf, suggestionFor } = await import(
	"../src/lib/money/to-sort"
);
const { lastMonths, median, summarise } = await import(
	"../src/lib/money/history"
);

const shop = { category: "shopping", person: false, fixed: false };
const none = { own: null, labelled: false };

test("to sort: no category or Other waits; a sure category doesn't", () => {
	assert.equal(whyToSort({ ...shop, category: null }, none), "unsorted");
	assert.equal(whyToSort({ ...shop, category: "other" }, none), "unsorted");
	assert.equal(whyToSort(shop, none), null);
});

test("to sort: Moosa's unsure guess waits until the user confirms it", () => {
	const shared = { category: "shopping", confidence: 0.4 };
	assert.equal(whyToSort(shop, { ...none, shared }), "guess");
	assert.equal(
		whyToSort(shop, { ...none, shared: { ...shared, confidence: 0.9 } }),
		null,
	);
	assert.equal(
		whyToSort(shop, { own: "shopping", labelled: false, shared }),
		null,
	);
});

test("to sort: a payment to a person nobody explained waits; bills don't", () => {
	const person = { category: "transfer", person: true, fixed: true };
	assert.equal(whyToSort(person, none), "person");
	assert.equal(whyToSort(person, { ...none, labelled: true }), null);
	assert.equal(whyToSort(person, { ...none, own: "entertainment" }), null);
	assert.equal(whyToSort({ ...shop, category: null, fixed: true }, none), null);
});

test("choices: the suggestion comes first, worded for people", () => {
	const people = choicesOf(true, "entertainment");
	assert.equal(people[0]?.id, "entertainment");
	assert.equal(people[0]?.label, "Going out or a trip");
	assert.equal(new Set(people.map((c) => c.id)).size, people.length);
	const shops = choicesOf(false, "transport");
	assert.equal(shops[0]?.label, "Transport");
});

test("suggestion: shops by name, people only from the user's own answers (#199)", () => {
	const base = { key: "x", amount: -2000, currency: "HUF" };
	assert.deepEqual(
		suggestionFor(
			{ ...base, title: "Uber Trip", category: null, person: false },
			"unsorted",
			[],
			undefined,
		),
		{ category: "transport", why: "From the name" },
	);
	assert.equal(
		suggestionFor(
			{ ...base, title: "Brendon Balogh", category: "transfer", person: true },
			"person",
			[],
			{ category: "shopping" },
		),
		null,
	);
	const said = suggestionFor(
		{
			...base,
			key: "brendon",
			title: "Brendon Balogh",
			category: "transfer",
			person: true,
		},
		"person",
		[
			{
				key: "brendon",
				amount: "-2100",
				currency: "HUF",
				category: "entertainment",
				occurredAt: new Date("2026-11-02T10:00:00Z"),
			},
		],
		undefined,
	);
	assert.equal(said?.category, "entertainment");
});

test("history: median, months and both directions", () => {
	assert.equal(median([300, 100, 200]), 200);
	assert.equal(median([100, 200]), 150);
	assert.deepEqual(lastMonths("2026-02-10", 3), [
		"2025-12",
		"2026-01",
		"2026-02",
	]);
	const at = (d: string) => new Date(`${d}T12:00:00Z`);
	const e = (
		id: string,
		direction: "out" | "in",
		cents: number,
		d: string,
	) => ({
		id: `00000000-0000-4000-8000-00000000000${id}`,
		direction,
		title: "Apa",
		cents,
		currency: "HUF",
		at: at(d),
		category: null,
		group: null,
	});
	const h = summarise(
		"apa",
		[
			e("1", "out", 500000, "2026-11-03"),
			e("2", "in", 2000000, "2026-12-01"),
			e("3", "out", 300000, "2026-12-02"),
		],
		"2026-12-06",
		true,
	);
	assert.equal(h.out?.total.amount, "8000.00");
	assert.equal(h.out?.count, 2);
	assert.equal(h.in?.total.amount, "20000.00");
	assert.equal(h.rows[0]?.id.endsWith("3"), true);
	assert.equal(h.months.length, 12);
	assert.equal(h.months[11]?.out.amount, "3000.00");
	assert.equal(h.months[11]?.in.amount, "20000.00");
	assert.equal(h.first, at("2026-11-03").toISOString());
});
