import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { habitSummarySchema, importUploadSchema } from "@moosa/shared";
import { analyseCsv, decodeUpload } from "../src/lib/import";
import { decodeBytes, detectDelimiter, parseCsv } from "../src/lib/import/csv";
import { dedupe, type Existing } from "../src/lib/import/dedupe";
import { detectLayout, mapGenericHeaders } from "../src/lib/import/layout";
import {
	anonymiseSample,
	HEADER_TASK,
	type HeaderMapper,
	headerMappingSchema,
	MAX_LLM_SAMPLE_ROWS,
	makeLlmHeaderMapper,
	mapWithLlm,
} from "../src/lib/import/llm";
import {
	type Candidate,
	flagRecurring,
	scrubDescription,
} from "../src/lib/import/normalise";
import {
	buildSummary,
	learningStage,
	type SummaryTransaction,
} from "../src/lib/import/summary";
import {
	detectDateOrder,
	parseAmount,
	parseCurrency,
	parseDate,
} from "../src/lib/import/values";
import type { StructuredClient } from "../src/lib/llm-seam";

const fixture = (name: string) =>
	readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

async function analyse(text: string, mapper?: HeaderMapper) {
	const r = await analyseCsv(text, { mapper });
	if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
	return r;
}

async function analyseFixture(name: string) {
	const { text, bytes } = decodeUpload({
		contentBase64: fixture(name).toString("base64"),
	});
	const r = await analyseCsv(text, { bytes });
	if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
	return r;
}

describe("csv reading", () => {
	test("quoted fields with delimiters, newlines and escaped quotes", () => {
		const rows = parseCsv(
			'a,b,c\r\n1,"Lidl, Budapest","say ""hi""\nthere"\r\n',
			",",
		);
		assert.deepEqual(rows, [
			["a", "b", "c"],
			["1", "Lidl, Budapest", 'say "hi"\nthere'],
		]);
	});

	test("BOM is stripped and blank lines are dropped", () => {
		const rows = parseCsv("﻿Date;Amount\n\n2026-11-01;-100\n", ";");
		assert.deepEqual(rows, [
			["Date", "Amount"],
			["2026-11-01", "-100"],
		]);
	});

	test("detects comma, semicolon and tab", () => {
		assert.equal(detectDelimiter("a,b,c\n1,2,3"), ",");
		assert.equal(
			detectDelimiter("Dátum;Összeg;Leírás\n2026.11.01.;-3 490,50;Lidl"),
			";",
		);
		assert.equal(detectDelimiter("a\tb\tc\n1\t2\t3"), "\t");
		assert.equal(detectDelimiter("just some words"), null);
	});

	test("decodes UTF-8 with BOM and falls back to Windows-1250", () => {
		const utf8 = new Uint8Array([
			0xef,
			0xbb,
			0xbf,
			...new TextEncoder().encode("Összeg"),
		]);
		assert.equal(decodeBytes(utf8), "Összeg");
		// "Összeg ő" in Windows-1250: Ö = 0xD6, ő = 0xF5
		const cp1250 = new Uint8Array([
			0xd6, 0x73, 0x73, 0x7a, 0x65, 0x67, 0x20, 0xf5,
		]);
		assert.equal(decodeBytes(cp1250), "Összeg ő");
	});
});

describe("amounts", () => {
	const cents = (raw: string, mark: "," | "." | null = null) =>
		parseAmount(raw, mark)?.cents;

	test("decimal comma, decimal point and thousands separators", () => {
		assert.equal(cents("-3 490,50"), -349050);
		assert.equal(cents("-3 490,50"), -349050);
		assert.equal(cents("1 234"), 123400);
		assert.equal(cents("3.490"), 349000);
		assert.equal(cents("1.234.567"), 123456700);
		assert.equal(cents("1,234.56"), 123456);
		assert.equal(cents("1.234,56"), 123456);
		assert.equal(cents("12.5"), 1250);
		assert.equal(cents("12,99"), 1299);
		assert.equal(cents("1'234.00"), 123400);
	});

	test("the column's decimal mark settles '1,234' vs '1.234'", () => {
		assert.equal(cents("1,234", ","), 123);
		assert.equal(cents("1,234", "."), 123400);
		assert.equal(cents("1,234"), 123400);
	});

	test("signs: leading, trailing, unicode minus, parentheses, ',-'", () => {
		assert.equal(cents("−1 000"), -100000);
		assert.equal(cents("1000-"), -100000);
		assert.equal(cents("(12.00)"), -1200);
		assert.equal(cents("+500"), 50000);
		assert.equal(cents("3 490,- Ft"), 349000);
	});

	test("currency inside the amount cell", () => {
		assert.deepEqual(parseAmount("-3 490 Ft"), {
			cents: -349000,
			currency: "HUF",
		});
		assert.deepEqual(parseAmount("€12.99"), { cents: 1299, currency: "EUR" });
		assert.deepEqual(parseAmount("12,99 EUR"), {
			cents: 1299,
			currency: "EUR",
		});
		assert.equal(parseAmount("1 200 HUF")?.currency, "HUF");
	});

	test("not an amount", () => {
		assert.equal(parseAmount(""), null);
		assert.equal(parseAmount("Lidl"), null);
		assert.equal(parseAmount("12-34-56"), null);
	});

	test("currency names", () => {
		assert.equal(parseCurrency("Ft"), "HUF");
		assert.equal(parseCurrency("huf"), "HUF");
		assert.equal(parseCurrency("€"), "EUR");
		assert.equal(parseCurrency("usd"), "USD");
		assert.equal(parseCurrency("bananas"), null);
	});
});

describe("dates", () => {
	test("ISO, with and without time", () => {
		assert.deepEqual(parseDate("2026-11-03"), {
			date: "2026-11-03",
			time: null,
		});
		assert.deepEqual(parseDate("2026-11-03 14:22:05"), {
			date: "2026-11-03",
			time: "14:22",
		});
		// An explicit offset is converted to Budapest time (UTC+1 in November).
		assert.deepEqual(parseDate("2026-11-03T23:30:00Z"), {
			date: "2026-11-04",
			time: "00:30",
		});
	});

	test("Hungarian and compact formats", () => {
		assert.deepEqual(parseDate("2026.11.03."), {
			date: "2026-11-03",
			time: null,
		});
		assert.deepEqual(parseDate("2026. 11. 03. 9:05"), {
			date: "2026-11-03",
			time: "09:05",
		});
		assert.deepEqual(parseDate("20261103"), {
			date: "2026-11-03",
			time: null,
		});
	});

	test("DD/MM/YYYY by default, MM/DD/YYYY when the column proves it", () => {
		assert.equal(parseDate("03/11/2026")?.date, "2026-11-03");
		assert.equal(parseDate("03.11.2026 18:40")?.time, "18:40");
		assert.equal(detectDateOrder(["11/03/2026", "11/25/2026"]), "mdy");
		assert.equal(detectDateOrder(["25/11/2026", "03/11/2026"]), "dmy");
		assert.equal(parseDate("11/25/2026", "mdy")?.date, "2026-11-25");
	});

	test("invalid dates", () => {
		assert.equal(parseDate("2026-02-30"), null);
		assert.equal(parseDate("hello"), null);
		assert.equal(parseDate("2026-11-03 25:00"), null);
	});
});

describe("Revolut export (6 weeks)", async () => {
	const r = await analyseFixture("revolut-6-weeks.csv");

	test("is recognised and spending only is kept", () => {
		assert.equal(r.layout, "revolut");
		assert.equal(r.candidates.length, 130);
		// 2 top-ups, 1 currency exchange, 1 transfer to a friend.
		assert.equal(r.skipped.transfers, 4);
		// Money from a parent and a card refund.
		assert.equal(r.skipped.income, 2);
		// One declined, one pending.
		assert.equal(r.skipped.notCompleted, 2);
		assert.equal(r.skipped.unparsable, 0);
		assert.deepEqual(r.period, { from: "2026-10-19", to: "2026-11-29" });
	});

	test("uses the started time, merchant rules and categories", () => {
		const first = r.candidates[0] as Candidate;
		assert.equal(first.occurredAt.toISOString(), "2026-10-19T06:47:00.000Z");
		assert.equal(first.merchantName, "Costa Coffee");
		assert.equal(first.category, "coffee");
		assert.equal(first.dateOnly, false);
		assert.equal(first.currency, "HUF");
	});

	test("flags fixed costs: subscription, recurring phone bill, rent transfer", () => {
		const fixed = r.candidates.filter((c) => c.fixedCost);
		assert.deepEqual(fixed.map((c) => c.merchantRaw).sort(), [
			"Fake Mobile Co",
			"Fake Mobile Co",
			"Rent (bank transfer)",
			"Spotify",
			"Spotify",
		]);
		// The landlord's name is never stored.
		assert.ok(!r.candidates.some((c) => /landlord/i.test(c.merchantRaw)));
	});

	test("summary reaches the Full stage", () => {
		const s = buildSummary(r.candidates, r.period ? [r.period] : []);
		habitSummarySchema.parse(s);
		// Flexible purchases only, as the score engine counts them.
		assert.deepEqual(s.learning, {
			daysWithData: 42,
			purchases: 125,
			stage: "full",
		});
		assert.equal(s.fixedCosts.monthly, 1990 + 6990 + 180000);
		assert.ok(s.patterns.includes("Most of your spending happens after 6 pm."));
		assert.ok(s.patterns.includes("Fridays are usually your biggest day."));
		assert.ok(s.patterns.length >= 3 && s.patterns.length <= 5);
	});
});

describe("OTP export (headerless, Windows-1250)", async () => {
	const r = await analyseFixture("otp-3-weeks.csv");

	test("is recognised and decoded", () => {
		assert.equal(r.layout, "otp");
		assert.equal(r.candidates.length, 29);
		assert.deepEqual(r.skipped, {
			income: 1,
			transfers: 2,
			notCompleted: 0,
			unparsable: 0,
		});
		assert.deepEqual(r.period, { from: "2026-11-02", to: "2026-11-22" });
		assert.ok(r.candidates.some((c) => c.merchantRaw === "TESZT PÉKSÉG KFT"));
	});

	test("rows are date-only and merchants are cleaned", () => {
		const bk = r.candidates.find((c) => c.merchantRaw === "BK 0423 BUDAPEST");
		assert.equal(bk?.merchantName, "Burger King");
		assert.equal(bk?.category, "fast_food");
		assert.equal(bk?.dateOnly, true);
	});

	test("rent paid by transfer stays as a fixed cost without the person's name", () => {
		const rent = r.candidates.find((c) => c.category === "rent");
		assert.equal(rent?.merchantRaw, "Rent (bank transfer)");
		assert.equal(rent?.fixedCost, true);
		assert.equal(rent?.amount, "150000");
	});

	test("3 weeks of history is the Early stage", () => {
		const s = buildSummary(r.candidates, r.period ? [r.period] : []);
		assert.equal(s.learning.stage, "early");
		assert.equal(s.timeOfDay, null);
	});
});

describe("saved and invested", () => {
	test("vault and broker moves are saved, vault money back is not income", async () => {
		const csv = [
			"Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance",
			"TRANSFER,Current,2026-11-03 10:00:00,2026-11-03 10:00:00,To pocket HUF Ski,-50000.00,0.00,HUF,COMPLETED,1",
			"TRANSFER,Current,2026-11-04 10:00:00,2026-11-04 10:00:00,Pocket withdrawal HUF Ski,20000.00,0.00,HUF,COMPLETED,1",
			"EXCHANGE,Current,2026-11-05 10:00:00,2026-11-05 10:00:00,Exchanged to EUR,-10000.00,0.00,HUF,COMPLETED,1",
			"CARD_PAYMENT,Current,2026-11-06 10:00:00,2026-11-06 10:00:00,REVOLUT TRADING,-30000.00,0.00,HUF,COMPLETED,1",
		].join("\n");
		const r = await analyse(csv);
		assert.deepEqual(
			r.candidates.map((c) => [
				c.category,
				c.merchantName,
				c.fixedCost,
				c.amount,
			]),
			[
				["saved", "Ski", true, "50000"],
				["saved", "Revolut Trading", true, "30000"],
			],
		);
		assert.deepEqual(
			r.incomes.map((i) => [i.category, i.payerName, i.payerKey]),
			[["from_savings", "Ski", "ski"]],
		);
		assert.equal(r.skipped.transfers, 1);
	});
});

describe("generic layouts", () => {
	test("Hungarian headers, BOM, CRLF, decimal comma, NBSP thousands", async () => {
		const csv =
			"﻿Számla: 11700000-00000000\r\n" +
			"Könyvelés dátuma;Partner neve;Közlemény;Összeg;Devizanem\r\n" +
			"2026.11.03.;LIDL 0087 BUDAPEST;;-3 490,50;HUF\r\n" +
			"2026.11.04.;Teszt Munkáltató Kft;Munkabér;250 000,00;HUF\r\n" +
			"2026.11.05.;Próba Kávézó;;-1 290,00;HUF\r\n";
		const r = await analyse(csv);
		assert.equal(r.layout, "generic");
		assert.equal(r.candidates.length, 2);
		assert.equal(r.candidates[0]?.amount, "3490.50");
		assert.equal(r.candidates[0]?.merchantName, "Lidl");
		assert.equal(r.skipped.income, 1);
	});

	test("debit/credit columns, separate time, DD/MM/YYYY, currency in the cell", async () => {
		const csv = [
			"Date,Time,Details,Money out,Money in,Balance",
			'25/11/2026,19:45,"Fake Pizza, Main St","€12.99",,100.00',
			"26/11/2026,08:10,Example Bakery,€3.50,,96.50",
			"27/11/2026,09:00,Salary,,€900.00,996.50",
		].join("\n");
		const r = await analyse(csv);
		assert.equal(r.candidates.length, 2);
		const pizza = r.candidates[0] as Candidate;
		assert.equal(pizza.currency, "EUR");
		assert.equal(pizza.amount, "12.99");
		assert.equal(pizza.dateOnly, false);
		assert.equal(pizza.occurredAt.toISOString(), "2026-11-25T18:45:00.000Z");
		assert.equal(r.skipped.income, 1);
	});

	test("a file of positive amounts only is read as purchases", async () => {
		const r = await analyse(
			"date,description,amount\n2026-11-01,Spar,1200\n2026-11-02,Lidl,3400\n",
		);
		assert.equal(r.candidates.length, 2);
		assert.equal(r.candidates[1]?.amount, "3400");
		assert.equal(r.currencyAssumed, true);
		assert.equal(r.candidates[1]?.currency, "HUF");
	});

	test("without signs, obvious income is still not a purchase", async () => {
		const r = await analyse(
			"date,description,amount\n2026-11-01,Spar,1200\n2026-11-02,Salary November,250000\n2026-11-03,Kártyás fizetés Lidl,900\n",
		);
		assert.equal(r.candidates.length, 2);
		assert.equal(r.skipped.income, 1);
	});

	test("direction column (Debit/Credit) overrides the sign", async () => {
		const r = await analyse(
			"Date;Description;Amount;Type\n2026-11-01;Spar;1200;Debit\n2026-11-02;Refund shop;500;Credit\n",
		);
		assert.equal(r.candidates.length, 1);
		assert.equal(r.skipped.income, 1);
	});

	test("header mapper recognises EN and HU synonyms", () => {
		const m = mapGenericHeaders(
			["Dátum", "Kereskedő", "Összeg", "Deviza", "Állapot"],
			0,
		);
		assert.deepEqual(
			[m?.date, m?.description, m?.amount, m?.currency, m?.status],
			[0, [1], 2, 3, 4],
		);
		assert.equal(mapGenericHeaders(["foo", "bar"], 0), null);
	});

	test("unknown layout goes to the LLM seam with anonymised samples only", async () => {
		const csv =
			"Kiadás napja|Hol|Mennyi\n2026-11-01|Test Person Shop|-1200\n2026-11-02|Spar|-800\n2026-11-03|Lidl|-500\n2026-11-04|Aldi|-100\n";
		let seen: { headers: string[]; rows: string[][] } | null = null;
		const mapper: HeaderMapper = {
			mapHeaders: async (headers, rows) => {
				seen = { headers, rows };
				return {
					layout: "x",
					headerRow: 0,
					date: 0,
					description: [1],
					amount: 2,
				};
			},
		};
		const r = await analyse(csv, mapper);
		assert.equal(r.layout, "llm");
		assert.equal(r.candidates.length, 4);
		const sent = seen as unknown as { headers: string[]; rows: string[][] };
		assert.deepEqual(sent.headers, ["Kiadás napja", "Hol", "Mennyi"]);
		assert.equal(sent.rows.length, MAX_LLM_SAMPLE_ROWS);
		assert.ok(!JSON.stringify(sent.rows).includes("Person"));
		assert.ok(!JSON.stringify(sent.rows).includes("Spar"));
	});

	test("an LLM mapping that points outside the columns is rejected", async () => {
		const mapper: HeaderMapper = {
			mapHeaders: async () => ({
				layout: "x",
				headerRow: 0,
				date: 9,
				description: [1],
				amount: 2,
			}),
		};
		const r = await analyseCsv("A|B|C\n2026-11-01|Spar|-1\n", { mapper });
		assert.equal(r.ok, false);
	});

	test("anonymiseSample keeps shapes, drops content", () => {
		const [row] = anonymiseSample([
			["2026-11-01", "Test Person", "HU12 1170 0000 1234 5678", "-3 490,50"],
		]);
		assert.equal(row?.[1], "Xxxx Xxxxxx");
		assert.ok(!/[1-8]/.test(row?.[2] ?? ""));
		assert.equal(row?.[3], "-9 999,99");
	});

	test("preamble lines before the header are skipped", () => {
		const m = detectLayout([
			["Account statement"],
			["Date", "Description", "Amount"],
			["2026-11-01", "Spar", "-1"],
		]);
		assert.equal(m?.headerRow, 1);
	});
});

describe("de-duplication", () => {
	const at = (iso: string) => new Date(iso);
	const cand = (over: Partial<Candidate>): Candidate => ({
		cents: 349000,
		amount: "3490",
		currency: "HUF",
		merchantRaw: "BK 0423 BUDAPEST",
		merchantName: "Burger King",
		category: "fast_food",
		occurredAt: at("2026-11-03T17:20:00Z"),
		day: "2026-11-03",
		dateOnly: false,
		fixedCost: false,
		...over,
	});
	const stored = (over: Partial<Existing>): Existing => ({
		amount: "3490",
		currency: "HUF",
		merchantRaw: "BK 0423 BUDAPEST",
		merchantName: "Burger King",
		occurredAt: at("2026-11-03T17:20:40Z"),
		dateOnly: false,
		...over,
	});

	test("same amount, currency, merchant and minute is a duplicate", () => {
		assert.equal(dedupe([cand({})], [stored({})]).duplicates, 1);
	});

	test("a different minute, amount or currency is not", () => {
		const r = dedupe(
			[
				cand({ occurredAt: at("2026-11-03T17:21:00Z") }),
				cand({ cents: 349100, amount: "3491" }),
				cand({ currency: "EUR" }),
			],
			[stored({})],
		);
		assert.equal(r.duplicates, 0);
		assert.equal(r.fresh.length, 3);
	});

	test("merchant matching survives different raw strings", () => {
		// A notification said "Burger King"; the bank file says "BK 0423 BUDAPEST".
		const r = dedupe(
			[cand({})],
			[stored({ merchantRaw: "Burger King", merchantName: null })],
		);
		assert.equal(r.duplicates, 1);
	});

	test("a stored row renamed later still catches the same purchase", () => {
		const raw = "ODDSHOP XYZ BT";
		const again = cand({ merchantRaw: raw, merchantName: "Oddshop XYZ BT" });
		const r = dedupe(
			[again],
			[stored({ merchantRaw: raw, merchantName: "Odd Shop" })],
		);
		assert.equal(r.duplicates, 1);
	});

	test("date-only rows compare by day", () => {
		const r = dedupe(
			[cand({ dateOnly: true, occurredAt: at("2026-11-03T11:00:00Z") })],
			[stored({})],
		);
		assert.equal(r.duplicates, 1);
	});

	test("duplicates inside the same file are dropped too", () => {
		const r = dedupe([cand({}), cand({})], []);
		assert.equal(r.fresh.length, 1);
		assert.equal(r.duplicates, 1);
	});

	test("re-importing a whole file finds only duplicates", async () => {
		const r = await analyseFixture("revolut-6-weeks.csv");
		const once = dedupe(r.candidates, []);
		const again = dedupe(
			r.candidates,
			once.fresh.map((c) => ({ ...c, merchantName: c.merchantName })),
		);
		assert.equal(again.fresh.length, 0);
		assert.equal(again.duplicates, r.candidates.length);
	});
});

describe("fixed costs", () => {
	const bill = (
		day: string,
		cents: number,
		merchantRaw = "Fake Gym",
	): Candidate => ({
		cents,
		amount: String(cents / 100),
		currency: "HUF",
		merchantRaw,
		merchantName: merchantRaw,
		category: null,
		occurredAt: new Date(`${day}T10:00:00Z`),
		day,
		dateOnly: false,
		fixedCost: false,
	});

	test("monthly, same merchant, within ±10% is fixed", () => {
		const list = [
			bill("2026-09-05", 1000000),
			bill("2026-10-05", 1050000),
			bill("2026-11-04", 980000),
		];
		flagRecurring(list);
		assert.ok(list.every((c) => c.fixedCost));
	});

	test("a price jump over 10% or a weekly rhythm is not", () => {
		const jump = [bill("2026-10-05", 1000000), bill("2026-11-05", 1300000)];
		const weekly = [bill("2026-11-01", 500000), bill("2026-11-08", 500000)];
		flagRecurring(jump);
		flagRecurring(weekly);
		assert.ok(![...jump, ...weekly].some((c) => c.fixedCost));
	});

	test("keywords flag bills on first sight", async () => {
		const r = await analyse(
			"date,description,amount\n2026-11-01,Yettel Hungary,-5990\n2026-11-02,Generali Biztosító,-8000\n2026-11-03,Netflix.com,-3490\n2026-11-04,Spar,-1000\n",
		);
		assert.deepEqual(
			r.candidates.map((c) => [c.category, c.fixedCost]),
			[
				["phone", true],
				["insurance", true],
				["subscription", true],
				["groceries", false],
			],
		);
	});

	test("card numbers and IBANs are scrubbed from descriptions", () => {
		assert.equal(
			scrubDescription("PAYPAL *SHOP 4111 1111 1111 1111"),
			"PAYPAL *SHOP",
		);
		assert.equal(scrubDescription("Ref 123456789 Lidl"), "Ref Lidl");
	});
});

describe("habit summary", () => {
	const tx = (
		iso: string,
		amount: string,
		category: string | null,
		extra: Partial<SummaryTransaction> = {},
	): SummaryTransaction => ({
		amount,
		merchantRaw: category ?? "x",
		currency: "HUF",
		category,
		occurredAt: new Date(iso),
		dateOnly: false,
		fixedCost: false,
		...extra,
	});

	test("numbers over a hand-checked week", () => {
		// Mon 2 Nov .. Sun 8 Nov 2026 (Budapest = UTC+1).
		const list = [
			tx("2026-11-02T07:00:00Z", "1000", "coffee"), // Mon 08:00
			tx("2026-11-04T18:30:00Z", "3000", "delivery"), // Wed 19:30
			tx("2026-11-06T20:00:00Z", "6000", "bars"), // Fri 21:00
			tx("2026-11-06T17:30:00Z", "2000", "restaurant"), // Fri 18:30
			tx("2026-11-08T11:00:00Z", "100000", "rent", { fixedCost: true }), // Sun
			tx("2026-11-07T11:00:00Z", "10", "other", { currency: "EUR" }),
		];
		const s = buildSummary(list);
		habitSummarySchema.parse(s);
		assert.deepEqual(s.period, { from: "2026-11-02", to: "2026-11-08" });
		assert.equal(s.daysCovered, 7);
		assert.equal(s.purchases, 6);
		assert.equal(s.currency, "HUF");
		assert.equal(s.otherCurrencyPurchases, 1);
		assert.deepEqual(s.fixedCosts, { purchases: 1, monthly: 100000 });
		// 12 000 flexible over 7 days -> 51 429 per 30 days.
		assert.equal(s.usualMonthlyFlexible, 51429);
		assert.deepEqual(s.usualPerWeekday, {
			mon: 1000,
			tue: 0,
			wed: 3000,
			thu: 0,
			fri: 8000,
			sat: 0,
			sun: 0,
		});
		assert.deepEqual(
			s.topCategories.map((c) => [c.category, c.amount, c.share]),
			[
				["bars", 6000, 0.5],
				["delivery", 3000, 0.25],
				["restaurant", 2000, 0.17],
				["coffee", 1000, 0.08],
			],
		);
		assert.deepEqual(s.timeOfDay, {
			morning: 0.08,
			afternoon: 0,
			evening: 0.92,
			night: 0,
		});
		assert.equal(s.learning.stage, "learning");
		assert.equal(s.patterns[0], "Most of your spending happens after 6 pm.");
	});

	test("date-only rows stay out of the time-of-day split", () => {
		const s = buildSummary([
			tx("2026-11-02T11:00:00Z", "1000", "groceries", { dateOnly: true }),
		]);
		assert.equal(s.timeOfDay, null);
	});

	test("covered periods count as days with data", () => {
		const s = buildSummary(
			[tx("2026-11-02T11:00:00Z", "1000", "groceries")],
			[{ from: "2026-10-01", to: "2026-11-02" }],
		);
		assert.equal(s.learning.daysWithData, 33);
		assert.equal(s.daysCovered, 33);
	});

	test("empty history", () => {
		const s = buildSummary([]);
		assert.equal(s.period, null);
		assert.deepEqual(s.patterns, []);
		assert.equal(s.learning.stage, "learning");
	});

	test("stage thresholds are the score engine's (lib/score/stage.ts)", () => {
		assert.equal(learningStage(6, 100), "learning");
		assert.equal(learningStage(7, 9), "learning");
		// Day 7 is still learning; the score starts on data day 8.
		assert.equal(learningStage(7, 10), "learning");
		assert.equal(learningStage(8, 10), "early");
		assert.equal(learningStage(8, 9), "learning");
		assert.equal(learningStage(27, 50), "early");
		assert.equal(learningStage(28, 10), "full");
		assert.equal(learningStage(60, 9), "learning");
	});
});

describe("malformed files", () => {
	const code = async (text: string, bytes?: number) => {
		const r = await analyseCsv(text, { bytes });
		assert.equal(r.ok, false);
		return r.ok ? null : r.code;
	};

	test("empty, binary, not a table, unknown layout, no purchases, too large", async () => {
		assert.equal(await code(""), "empty");
		assert.equal(await code("   \n \n"), "empty");
		assert.equal(await code("%PDF-1.7 binary"), "not_csv");
		assert.equal(await code("PK\u0003\u0004 xlsx"), "not_csv");
		assert.equal(await code("hello there\nthis is a letter"), "not_csv");
		assert.equal(await code("Dear bank, please send my statement."), "not_csv");
		assert.equal(await code("Date,Description,Amount\n"), "empty");
		assert.equal(await code("foo,bar,baz\n1,2,3\n"), "unknown_layout");
		assert.equal(
			await code(
				"date,description,amount,type\n2026-11-01,Salary,1000,Credit\n",
			),
			"no_purchases",
		);
		assert.equal(await code("a,b\n1,2", 3 * 1024 * 1024), "too_large");
	});

	test("rows that cannot be read are counted, not fatal", async () => {
		const r = await analyse(
			"date,description,amount\n2026-11-01,Spar,-1200\nnot a date,Lidl,-5\n2026-11-02,Aldi,abc\n",
		);
		assert.equal(r.candidates.length, 1);
		assert.equal(r.skipped.unparsable, 2);
	});

	test("upload schema needs exactly one content field", () => {
		assert.equal(
			importUploadSchema.safeParse({ filename: "a.csv" }).success,
			false,
		);
		assert.equal(
			importUploadSchema.safeParse({
				filename: "a.csv",
				content: "x",
				contentBase64: "eA==",
			}).success,
			false,
		);
		assert.equal(
			importUploadSchema.safeParse({ filename: "a.csv", content: "x" }).success,
			true,
		);
	});
});

describe("LLM header mapping through the shared client (#7)", () => {
	type FakeCall = Parameters<StructuredClient>[0];
	const fake = (reply: unknown) => {
		const calls: FakeCall[] = [];
		const client = (async (opts: FakeCall) => {
			calls.push(opts);
			if (reply instanceof Error) throw reply;
			if (reply === "fallback") return opts.fallback;
			if (reply === "never") return new Promise(() => {});
			return reply;
		}) as StructuredClient;
		return { client, calls };
	};
	const live = () => true;
	const csv =
		"Booking day;Partner;Sum;Cur\n2026-11-01;Test Person Shop;-1200;HUF\n2026-11-02;Spar Budapest;-800;HUF\n2026-11-03;Lidl;-500;HUF\n2026-11-04;Aldi;-100;HUF\n";
	const names = {
		date: "Booking day",
		time: null,
		amount: "Sum",
		debit: null,
		credit: null,
		currency: "Cur",
		description: ["Partner"],
		type: null,
		status: null,
	};

	test("a valid mapping imports the file; only headers and 3 anonymised rows are sent", async () => {
		const { client, calls } = fake(names);
		const r = await analyse(csv, makeLlmHeaderMapper({ client, isLive: live }));
		assert.equal(r.layout, "llm");
		assert.equal(r.candidates.length, 4);
		assert.equal(calls.length, 1);
		assert.equal(calls[0].task, HEADER_TASK);
		assert.equal(calls[0].schema, headerMappingSchema);
		const input = calls[0].input as {
			headers: string[];
			sampleRows: string[][];
		};
		assert.deepEqual(Object.keys(input).sort(), ["headers", "sampleRows"]);
		assert.deepEqual(input.headers, ["Booking day", "Partner", "Sum", "Cur"]);
		assert.equal(input.sampleRows.length, MAX_LLM_SAMPLE_ROWS);
		const sent = JSON.stringify(input);
		for (const secret of ["Person", "Spar", "Budapest", "Lidl", "1200"])
			assert.ok(!sent.includes(secret), secret);
	});

	test("invalid mappings are rejected with unknown_layout", async () => {
		for (const bad of [
			{ ...names, date: "Datum" }, // not a header
			{ ...names, amount: null }, // no money column
			{ ...names, description: [] }, // no description
			{ ...names, currency: "Sum" }, // one column for two fields
			{ ...names, date: "Partner", description: ["Booking day"] }, // dates are not dates
			{ ...names, amount: "Partner", description: ["Sum"] }, // amounts are not amounts
		]) {
			const { client } = fake(bad);
			const r = await analyseCsv(csv, {
				mapper: makeLlmHeaderMapper({ client, isLive: live }),
			});
			assert.equal(r.ok ? "ok" : r.code, "unknown_layout", JSON.stringify(bad));
		}
	});

	test("client fallback, error and mock mode give unknown_layout; mock mode makes no call", async () => {
		for (const reply of ["fallback", new Error("down")]) {
			const { client } = fake(reply);
			const r = await analyseCsv(csv, {
				mapper: makeLlmHeaderMapper({ client, isLive: live }),
			});
			assert.equal(r.ok ? "ok" : r.code, "unknown_layout");
		}
		const { client, calls } = fake(names);
		const r = await analyseCsv(csv, {
			mapper: makeLlmHeaderMapper({ client, isLive: () => false }),
		});
		assert.equal(r.ok ? "ok" : r.code, "unknown_layout");
		assert.equal(calls.length, 0);
	});

	test("a mapper that never answers times out to unknown_layout", async () => {
		const { client } = fake("never");
		const t0 = Date.now();
		const m = await mapWithLlm(
			makeLlmHeaderMapper({ client, isLive: live }),
			["Booking day", "Partner", "Sum", "Cur"],
			[["2026-11-01", "Spar", "-1", "HUF"]],
			0,
			50,
		);
		assert.equal(m, null);
		// Proves the 50 ms timeout won, not the 5 s default; loose enough for a busy machine.
		assert.ok(Date.now() - t0 < 2000);
	});
});
