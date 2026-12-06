// The live balance's arithmetic, to the cent. Pure: no database, no network.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { forgetRates, ratesInto } from "../src/lib/balance/fx";
import {
	convert,
	daysUntil,
	fromCents,
	liveFrom,
	type Rates,
	runningBalance,
	safePerDay,
	toCents,
	type Walkable,
} from "../src/lib/balance/math";
import { billsDue, nextMonthSameDay, type Paid } from "../src/lib/balance/safe";
import { pickBalance } from "../src/lib/balance/store";
import type { EbBalance } from "../src/lib/bank/client";

const noRates: Rates = () => null;
const huf = { cents: 2248836, currency: "HUF" };

test("toCents and fromCents round-trip exact amounts", () => {
	assert.equal(toCents("22488.36"), 2248836);
	assert.equal(toCents(0.1 + 0.2), 30);
	assert.equal(toCents("1.005") === 100 || toCents("1.005") === 101, true);
	assert.equal(fromCents(2248836), "22488.36");
	assert.equal(fromCents(0), "0.00");
	assert.equal(fromCents(5), "0.05");
});

test("fromCents handles negatives and small values", () => {
	assert.equal(fromCents(-5), "-0.05");
	assert.equal(fromCents(-100), "-1.00");
	assert.equal(fromCents(-2248836), "-22488.36");
	assert.equal(fromCents(99), "0.99");
});

test("convert: same currency passes through, no rate gives null", () => {
	assert.equal(convert(1234, "HUF", "HUF", noRates), 1234);
	assert.equal(convert(1234, "EUR", "HUF", noRates), null);
	assert.equal(
		convert(1000, "EUR", "HUF", (c) => (c === "EUR" ? 400 : null)),
		400000,
	);
	assert.equal(
		convert(333, "EUR", "HUF", () => 0.5),
		167,
	);
});

test("liveFrom: anchor plus purchases and incomes is exact in cents", () => {
	const r = liveFrom(
		huf,
		[
			{ cents: -125050, currency: "HUF" },
			{ cents: -300000, currency: "HUF" },
			{ cents: 500000, currency: "HUF" },
		],
		noRates,
	);
	assert.deepEqual(r, { cents: 2323786, partial: false });
	assert.equal(fromCents(r.cents), "23237.86");
});

test("liveFrom: no movements returns the anchor", () => {
	assert.deepEqual(liveFrom(huf, [], noRates), {
		cents: 2248836,
		partial: false,
	});
});

test("liveFrom: can go negative", () => {
	const r = liveFrom(
		{ cents: 1000, currency: "HUF" },
		[{ cents: -2005, currency: "HUF" }],
		noRates,
	);
	assert.equal(r.cents, -1005);
	assert.equal(fromCents(r.cents), "-10.05");
});

test("liveFrom: foreign money converted with a rate, left out and partial without", () => {
	const eur: Rates = (c) => (c === "EUR" ? 400 : null);
	assert.deepEqual(liveFrom(huf, [{ cents: -1000, currency: "EUR" }], eur), {
		cents: 2248836 - 400000,
		partial: false,
	});
	assert.deepEqual(
		liveFrom(
			huf,
			[
				{ cents: -1000, currency: "EUR" },
				{ cents: -100, currency: "HUF" },
			],
			noRates,
		),
		{ cents: 2248736, partial: true },
	);
});

const at = (iso: string) => new Date(iso);
const w = (id: string, iso: string, cents: number, cash = false): Walkable => ({
	id,
	occurredAt: at(iso),
	cents,
	currency: "HUF",
	cash,
});

test("runningBalance walks back from the known balance, newest first", () => {
	const items = [
		w("a", "2026-12-01T10:00:00Z", -1000),
		w("b", "2026-12-02T10:00:00Z", 5000),
		w("c", "2026-12-03T10:00:00Z", -2000),
	];
	const out = runningBalance({ cents: 10000, currency: "HUF" }, items, noRates);
	assert.equal(out.get("c"), 10000);
	assert.equal(out.get("b"), 12000);
	assert.equal(out.get("a"), 7000);
});

test("runningBalance: cash gets null and does not move the walk", () => {
	const items = [
		w("a", "2026-12-01T10:00:00Z", -1000),
		w("cash", "2026-12-02T10:00:00Z", -9999, true),
		w("c", "2026-12-03T10:00:00Z", -2000),
	];
	const out = runningBalance({ cents: 10000, currency: "HUF" }, items, noRates);
	assert.equal(out.get("cash"), null);
	assert.equal(out.get("c"), 10000);
	assert.equal(out.get("a"), 12000);
});

test("runningBalance: same timestamp puts money out above money in", () => {
	const items = [
		w("in", "2026-12-01T10:00:00Z", 5000),
		w("out", "2026-12-01T10:00:00Z", -3000),
	];
	const out = runningBalance({ cents: 10000, currency: "HUF" }, items, noRates);
	// out is newer: it shows the known balance; in follows below it.
	assert.equal(out.get("out"), 10000);
	assert.equal(out.get("in"), 13000);
});

test("runningBalance: foreign item without a rate does not move the walk", () => {
	const items: Walkable[] = [
		{ ...w("f", "2026-12-02T10:00:00Z", -500), currency: "EUR" },
		w("a", "2026-12-01T10:00:00Z", -1000),
	];
	const out = runningBalance({ cents: 10000, currency: "HUF" }, items, noRates);
	assert.equal(out.get("f"), 10000);
	assert.equal(out.get("a"), 10000);
});

test("daysUntil counts whole days, at least 1", () => {
	assert.equal(daysUntil("2026-12-06", "2026-12-10"), 4);
	assert.equal(daysUntil("2026-12-06", "2026-12-07"), 1);
	assert.equal(daysUntil("2026-12-06", "2026-12-06"), 1);
	assert.equal(daysUntil("2026-12-06", "2026-12-01"), 1);
	assert.equal(daysUntil("2026-12-30", "2027-01-02"), 3);
});

test("safePerDay rounds down to whole forint and never below 1 day", () => {
	// 1000.00 left over 3 days = 333.33 -> 333.00
	assert.deepEqual(
		safePerDay({ balance: 100000, bills: 0, saving: 0, days: 3 }),
		{
			left: 100000,
			perDay: 33300,
		},
	);
	assert.equal(
		safePerDay({ balance: 99999, bills: 0, saving: 0, days: 1 }).perDay,
		99900,
	);
	assert.equal(
		safePerDay({ balance: 50000, bills: 10000, saving: 5000, days: 0 }).perDay,
		35000,
	);
});

test("safePerDay: negative left stays negative and rounds down", () => {
	const r = safePerDay({ balance: 10000, bills: 30000, saving: 0, days: 3 });
	assert.equal(r.left, -20000);
	// -200.00 / 3 = -66.67 -> floor to -67.00
	assert.equal(r.perDay, -6700);
});

test("nextMonthSameDay keeps short months and rolls the year", () => {
	assert.equal(nextMonthSameDay("2026-01-31"), "2026-02-28");
	assert.equal(nextMonthSameDay("2028-01-31"), "2028-02-29");
	assert.equal(nextMonthSameDay("2026-12-15"), "2027-01-15");
	assert.equal(nextMonthSameDay("2026-03-31"), "2026-04-30");
	assert.equal(nextMonthSameDay("2026-05-10"), "2026-06-10");
});

const bill = (key: string, date: string, cents = 100000): Paid => ({
	key,
	name: key,
	date,
	cents,
	currency: "HUF",
});

test("billsDue: a bill paid a month ago comes due again before payday", () => {
	// Paid 25 days ago (older than 21), next due in 5 days.
	const due = billsDue(
		[bill("rent", "2026-11-15")],
		"2026-12-10",
		"2026-12-31",
	);
	assert.deepEqual(due, [
		{ name: "rent", date: "2026-12-15", cents: 100000, currency: "HUF" },
	]);
});

test("billsDue: paid 10 days ago is this month's, excluded", () => {
	assert.deepEqual(
		billsDue([bill("rent", "2026-11-30")], "2026-12-10", "2027-01-15"),
		[],
	);
});

test("billsDue: due after the cut-off is excluded; on it is included", () => {
	assert.deepEqual(
		billsDue([bill("rent", "2026-11-15")], "2026-12-10", "2026-12-14"),
		[],
	);
	assert.equal(
		billsDue([bill("rent", "2026-11-15")], "2026-12-10", "2026-12-15").length,
		1,
	);
});

test("billsDue: already past this month is excluded", () => {
	// Paid 35 days ago: next one was due 5 days ago, not after today.
	assert.deepEqual(
		billsDue([bill("rent", "2026-11-05")], "2026-12-10", "2026-12-31"),
		[],
	);
});

test("billsDue: one per shop, the latest wins; sorted by date", () => {
	const due = billsDue(
		[
			bill("gym", "2026-10-20", 1),
			bill("gym", "2026-11-18", 2),
			bill("rent", "2026-11-15", 3),
		],
		"2026-12-10",
		"2026-12-31",
	);
	assert.deepEqual(
		due.map((d) => [d.name, d.date, d.cents]),
		[
			["rent", "2026-12-15", 3],
			["gym", "2026-12-18", 2],
		],
	);
});

const eb = (type: string | null, amount: string): EbBalance => ({
	balance_amount: { amount, currency: "HUF" },
	balance_type: type,
});

test("pickBalance prefers ITAV over CLBD, falls back to the first, null when empty", () => {
	assert.equal(
		pickBalance([eb("CLBD", "1"), eb("ITAV", "2")])?.balance_amount.amount,
		"2",
	);
	assert.equal(
		pickBalance([eb("ZZZZ", "9"), eb("OTHR", "8")])?.balance_amount.amount,
		"9",
	);
	assert.equal(
		pickBalance([eb("OPBD", "5"), eb("CLBD", "6")])?.balance_amount.amount,
		"6",
	);
	assert.equal(pickBalance([]), null);
});

const frankfurter = (rates: Record<string, number>, calls: { n: number }) =>
	(async () => {
		calls.n++;
		return new Response(JSON.stringify({ rates }), { status: 200 });
	}) as unknown as typeof fetch;

beforeEach(() => forgetRates());

test("fx: rates are inverted into units of home per 1 foreign", async () => {
	const calls = { n: 0 };
	const rate = await ratesInto("HUF", ["EUR", "HUF"], {
		fetcher: frankfurter({ EUR: 0.0025 }, calls),
		now: 1_000,
	});
	assert.equal(rate("HUF"), 1);
	assert.ok(Math.abs((rate("EUR") ?? 0) - 400) < 1e-9);
	assert.equal(rate("USD"), null);
});

test("fx: cached within 12 hours, refetched after, and when a currency is missing", async () => {
	const calls = { n: 0 };
	const fetcher = frankfurter({ EUR: 0.0025, USD: 0.003 }, calls);
	await ratesInto("HUF", ["EUR"], { fetcher, now: 0 });
	await ratesInto("HUF", ["EUR"], { fetcher, now: 3_600_000 });
	assert.equal(calls.n, 1);
	await ratesInto("HUF", ["EUR"], { fetcher, now: 13 * 3_600_000 });
	assert.equal(calls.n, 2);
	await ratesInto("HUF", ["GBP"], { fetcher, now: 13 * 3_600_000 });
	assert.equal(calls.n, 3);
});

test("fx: no fetch when only the home currency is needed", async () => {
	const calls = { n: 0 };
	const rate = await ratesInto("HUF", ["HUF"], {
		fetcher: frankfurter({}, calls),
	});
	assert.equal(calls.n, 0);
	assert.equal(rate("HUF"), 1);
});

test("fx: a failing service gives a null rate; old rates are kept", async () => {
	const failing = (async () => {
		throw new Error("offline");
	}) as unknown as typeof fetch;
	const rate = await ratesInto("HUF", ["EUR"], { fetcher: failing, now: 0 });
	assert.equal(rate("EUR"), null);
	assert.equal(rate("HUF"), 1);
	const bad = (async () =>
		new Response("no", { status: 500 })) as unknown as typeof fetch;
	assert.equal(
		(await ratesInto("HUF", ["EUR"], { fetcher: bad, now: 0 }))("EUR"),
		null,
	);

	const calls = { n: 0 };
	await ratesInto("HUF", ["EUR"], {
		fetcher: frankfurter({ EUR: 0.0025 }, calls),
		now: 0,
	});
	const later = await ratesInto("HUF", ["EUR"], {
		fetcher: failing,
		now: 20 * 3_600_000,
	});
	assert.ok(Math.abs((later("EUR") ?? 0) - 400) < 1e-9);
});
