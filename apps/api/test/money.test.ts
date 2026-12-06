import assert from "node:assert/strict";
import { test } from "node:test";
import type { EbTransaction } from "../src/lib/bank/client";
import { toIncomes, toPurchases } from "../src/lib/bank/map";
import { cleanMerchant } from "../src/lib/categorise/brands";
import { savingDestination } from "../src/lib/categorise/savings";
import {
	keyOf,
	looksLikePerson,
	maskPeople,
	pickAsks,
} from "../src/lib/money/store";

const entry = (over: Partial<EbTransaction>): EbTransaction => ({
	transaction_amount: { amount: "10000.00", currency: "HUF" },
	credit_debit_indicator: "CRDT",
	status: "BOOK",
	booking_date: "2026-12-01",
	...over,
});

test("money in from others is kept, own movements and pending are not", () => {
	const incomes = toIncomes([
		entry({
			debtor: { name: "ACME Kft" },
			remittance_information: ["Munkabér november"],
		}),
		entry({ debtor: { name: "Kovács Anna" } }),
		entry({ remittance_information: ["Exchanged to EUR"] }),
		entry({ debtor: { name: "Péntek Gábor" }, status: "PDNG" }),
		entry({ credit_debit_indicator: "DBIT", creditor: { name: "Lidl" } }),
		entry({
			debtor: { name: "Budapesti Corvinus Egyetem" },
			remittance_information: ["Tanulmányi ösztöndíj"],
		}),
	]);
	assert.deepEqual(
		incomes.map((i) => [i.payerName, i.payerKey, i.category, i.amount]),
		[
			["ACME Kft", "acmekft", "salary", "10000.00"],
			["Kovács Anna", "kovacsanna", null, "10000.00"],
			[
				"Budapesti Corvinus Egyetem",
				"budapesticorvinusegyetem",
				"scholarship",
				"10000.00",
			],
		],
	);
});

test("money back from a vault is from_savings", () => {
	const incomes = toIncomes([
		entry({ remittance_information: ["Top-up from Revolut savings vault"] }),
	]);
	assert.deepEqual(
		incomes.map((i) => [i.category, i.payerName, i.payerKey]),
		[["from_savings", "Savings vault", "savingsvault"]],
	);
});

test("broker destinations match the stored purchase key", () => {
	for (const text of ["TRADING 212", "IBKR"]) {
		const [p] = toPurchases([
			entry({ credit_debit_indicator: "DBIT", creditor: { name: text } }),
		]);
		assert.ok(p);
		assert.equal(p.category, "saved");
		assert.equal(savingDestination(text).key, keyOf(p));
	}
});

test("a counterparty's name never reaches a saved row", () => {
	const memo = (m: string, dir: "DBIT" | "CRDT") =>
		entry({
			credit_debit_indicator: dir,
			debtor: { name: "Kovács Anna" },
			creditor: { name: "Kovács Anna" },
			remittance_information: [m],
		});
	const [p] = toPurchases([memo("To pocket HUF Ski", "DBIT")]);
	const [i] = toIncomes([memo("Pocket withdrawal HUF Ski", "CRDT")]);
	assert.ok(p && i);
	assert.deepEqual(
		[p.merchantName, i.payerName, p.category, i.category],
		["Ski", "Ski", "saved", "from_savings"],
	);
	assert.equal(keyOf(p), i.payerKey);
	assert.doesNotMatch(JSON.stringify([p, i]), /Kov|Anna/);
});

test("a vault move with no counterparty name keeps one destination", () => {
	const [p] = toPurchases([
		entry({
			credit_debit_indicator: "DBIT",
			remittance_information: ["To pocket HUF Ski"],
		}),
	]);
	const [i] = toIncomes([
		entry({ remittance_information: ["Pocket withdrawal HUF Ski"] }),
	]);
	assert.ok(p && i);
	assert.equal(p.merchantName, "Ski");
	assert.equal(keyOf(p), i.payerKey);
});

test("a vault destination has one key in both directions", () => {
	assert.equal(
		savingDestination("To pocket HUF Ski").key,
		savingDestination("Pocket withdrawal HUF Ski").key,
	);
	assert.equal(savingDestination("To savings vault").name, "Savings vault");
	assert.equal(savingDestination("To savings vault").key, "savingsvault");
});

test("a payment to a person is a purchase with the same key its income uses", () => {
	const [p] = toPurchases([
		entry({
			credit_debit_indicator: "DBIT",
			creditor: { name: "KOVÁCS ANNA" },
		}),
	]);
	assert.ok(p);
	assert.equal(p.category, null);
	assert.equal(keyOf(p), "kovacsanna");
});

const NOW = new Date("2026-12-05T12:00:00Z");
const row = (
	key: string,
	amount: string,
	day: string,
	direction: "in" | "out" = "out",
) => ({
	key,
	direction,
	name: key,
	amount,
	currency: "HUF",
	occurredAt: new Date(`${day}T12:00:00Z`),
});

test("asks are grouped per person, biggest first, at most the max", () => {
	const asks = pickAsks(
		[
			row("anna", "4000", "2026-12-01"),
			row("anna", "6000", "2026-12-03"),
			row("bela", "150000", "2026-12-02"),
			row("cili", "500", "2026-12-04"),
			row("dani", "300", "2026-12-04"),
			row("anna", "2000", "2026-12-04", "in"),
		],
		new Map(),
		NOW,
		3,
	);
	assert.deepEqual(
		asks.map((a) => [a.key, a.direction, a.count, a.total.amount]),
		[
			["bela", "out", 1, "150000.00"],
			["anna", "out", 2, "10000.00"],
			["anna", "in", 1, "2000.00"],
		],
	);
	assert.equal(asks[1]?.lastAt, "2026-12-03T12:00:00.000Z");
});

test("a merged ask lists every payment in it, newest first (#265)", () => {
	const [anna] = pickAsks(
		[row("anna", "-4000", "2026-12-01"), row("anna", "-6000", "2026-12-03")],
		new Map(),
		NOW,
	);
	assert.deepEqual(anna?.payments, [
		{
			occurredAt: "2026-12-03T12:00:00.000Z",
			amount: { amount: "6000.00", currency: "HUF" },
		},
		{
			occurredAt: "2026-12-01T12:00:00.000Z",
			amount: { amount: "4000.00", currency: "HUF" },
		},
	]);
});

test("the deck reaches 90 days back and holds up to 50 asks (#265)", () => {
	const many = Array.from({ length: 60 }, (_, i) =>
		row(`shop${i}`, String(1000 + i), "2026-12-01"),
	);
	const asks = pickAsks(
		[
			...many,
			row("autumn", "500", "2026-09-10"),
			row("summer", "500", "2026-08-30"),
		],
		new Map(),
		NOW,
	);
	assert.equal(asks.length, 50);
	const few = pickAsks(
		[row("autumn", "500", "2026-09-10"), row("summer", "500", "2026-08-30")],
		new Map(),
		NOW,
	);
	assert.deepEqual(
		few.map((a) => a.key),
		["autumn"],
	);
});

test("answered and snoozed people are not asked, old payments are ignored", () => {
	const label = (
		key: string,
		category: string | null,
		snoozedUntil: Date | null,
	) => ({
		userId: "u",
		key,
		direction: "out" as const,
		category,
		note: null,
		snoozedUntil,
		updatedAt: NOW,
	});
	const asks = pickAsks(
		[
			row("anna", "4000", "2026-12-01"),
			row("bela", "5000", "2026-12-01"),
			row("cili", "5000", "2026-12-01"),
			row("old", "99000", "2026-08-01"),
		],
		new Map([
			["out|anna", label("anna", "restaurant", null)],
			["out|bela", label("bela", null, new Date("2026-12-07T00:00:00Z"))],
			["out|cili", label("cili", null, new Date("2026-12-04T00:00:00Z"))],
		]),
		NOW,
	);
	assert.deepEqual(
		asks.map((a) => a.key),
		["cili"],
	);
});

const person = (
	source: string,
	category: string | null,
	merchantName: string | null,
) => ({ source, category, merchantName, merchantRaw: merchantName ?? "x" });

test("maskPeople hides a person's name on bank and import rows with no category", () => {
	for (const source of ["bank", "import"]) {
		const [r] = maskPeople([person(source, null, "Kiss Pista")], new Map());
		assert.equal(r?.merchantName, "a friend");
		assert.equal(r?.merchantRaw, "a friend");
	}
});

test("maskPeople hides a labelled person, keeps a known shop and other sources", () => {
	const hidden = new Map([[keyOf(person("bank", null, "Kiss Pista")), null]]);
	const out = maskPeople(
		[
			person("bank", "friends", "Kiss Pista"),
			person("bank", "groceries", "Spar"),
			person("notification", null, "Kiss Pista"),
		],
		hidden,
	);
	assert.equal(out[0]?.merchantName, "a friend");
	assert.equal(out[1]?.merchantName, "Spar");
	assert.equal(out[2]?.merchantName, "Kiss Pista");
});

test("person-like names are hidden, unknown shops keep their name for goal matching", () => {
	for (const name of [
		"Kovács Anna",
		"KISS PISTA",
		"Nagy Béla Ádám",
		"O'Brien Seán",
	])
		assert.equal(looksLikePerson(name), true, name);
	for (const name of [
		"HELL ENERGY SHOP 4411",
		"Lidl",
		"Spar Market Kft",
		"Espresso Embassy Cafe",
		"Budapesti Corvinus Egyetem",
		"Bank transfer",
	])
		assert.equal(looksLikePerson(name), false, name);
	const [shop] = maskPeople(
		[person("bank", null, "HELL ENERGY SHOP 4411")],
		new Map(),
	);
	assert.equal(shop?.merchantName, "HELL ENERGY SHOP 4411");
});

test("#231: a company the user answered about keeps its name", () => {
	const uber = {
		source: "bank",
		category: "transport",
		merchantName: "Uber Payments Bv",
		merchantRaw: "Uber Payments BV",
	};
	assert.equal(
		maskPeople([uber], new Map([[keyOf(uber), null]]))[0]?.merchantName,
		"Uber Payments Bv",
	);
	const kft = person("bank", "groceries", "Kis Bolt Kft");
	assert.equal(
		maskPeople([kft], new Map([[keyOf(kft), null]]))[0]?.merchantName,
		"Kis Bolt Kft",
	);
});
test("a labelled person is named by the user's words, else 'a friend'", () => {
	const anna = person("bank", "transfer", "Kovács Anna");
	assert.equal(
		maskPeople(
			[anna],
			new Map([[keyOf(anna), "my half of the skiing trip"]]),
		)[0]?.merchantName,
		"my half of the skiing trip",
	);
	assert.equal(
		maskPeople([anna], new Map([[keyOf(anna), null]]))[0]?.merchantName,
		"a friend",
	);
});
test("a payment's own note names a masked person before the label's note", () => {
	const anna = { ...person("bank", "transfer", "Kovács Anna"), id: "t1" };
	const hidden = new Map([[keyOf(anna), "my half of the skiing trip"]]);
	assert.equal(
		maskPeople([anna], hidden, new Map([["t1", "Sunday dinner"]]))[0]
			?.merchantName,
		"Sunday dinner",
	);
	assert.equal(
		maskPeople([anna], hidden)[0]?.merchantName,
		"my half of the skiing trip",
	);
});
test("a labelled person whose name holds a shop word stays hidden", () => {
	const bar = person("bank", "restaurant", "Bar Anna");
	assert.equal(
		maskPeople([bar], new Map([[keyOf(bar), null]]))[0]?.merchantName,
		"Bank transfer",
	);
});
test("an unknown one-word shop still reaches goal matching by name", () => {
	assert.equal(
		maskPeople([person("bank", null, "Mammut")], new Map())[0]?.merchantName,
		"Mammut",
	);
});

test("a brand inside a person's name does not unmask them", () => {
	const gaspar = {
		source: "bank",
		category: "groceries",
		merchantName: "Spar",
		merchantRaw: "GASPAR ANNA",
	};
	const kaldi = person("bank", "friends", "KALDI PETER");
	for (const r of [gaspar, kaldi]) {
		const out = maskPeople([r], new Map([[keyOf(r), null]]))[0];
		assert.notEqual(out?.merchantRaw, r.merchantRaw);
	}
});

test("an answered brand keeps its name whatever its raw text", () => {
	for (const merchantRaw of [
		"MCDONALDS 1234 BUDAPEST",
		"IBKR LTD",
		"BIOTECHUSA WEBSHOP",
		"UBER *EATS PENDING",
	]) {
		const merchantName = cleanMerchant(merchantRaw).merchantName;
		const r = { source: "bank", category: "x", merchantName, merchantRaw };
		assert.equal(
			maskPeople([r], new Map([[keyOf(r), null]]))[0]?.merchantName,
			merchantName,
			merchantRaw,
		);
	}
});
