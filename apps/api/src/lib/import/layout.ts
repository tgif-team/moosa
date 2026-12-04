// Column layout detection: which column holds the date, amount, merchant...
// Known bank profiles first, then a heuristic over header names (EN + HU).
import { parseAmount, parseDate } from "./values";

export type Mapping = {
	/** Name reported back to the client: "revolut", "otp", "generic", "llm". */
	layout: string;
	/** Index of the header row in the parsed records, or -1 for headerless files. */
	headerRow: number;
	date: number;
	/** Separate time column, when the bank splits date and time. */
	time?: number;
	/** One signed amount column... */
	amount?: number;
	/** ...or separate money-out / money-in columns. */
	debit?: number;
	credit?: number;
	currency?: number;
	/** Merchant / description columns, most useful first. First non-empty wins. */
	description: number[];
	/** Transaction type ("CARD_PAYMENT", "Átutalás", "T"/"J"...). */
	type?: number;
	/** Row status ("COMPLETED", "PENDING"...). Rows not completed are skipped. */
	status?: number;
};

export const normaliseHeader = (h: string) =>
	h
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim();

// --- Revolut (personal account statement, "Excel"/CSV export) ---------------
// Header verified against two independent third-party parsers of real exports:
//   ledger-autosync's Revolut plugin, FIELDSET (Debian sources):
//     https://sources.debian.org/src/ledger-autosync/1.2.0-1/examples/plugins/revolut.py
//   LedgerBridge's Revolut converter notes: https://ledgerbridge-2ja.pages.dev/convert/revolut
// "Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance"
// Dates "YYYY-MM-DD HH:MM:SS", amount signed (negative = money out),
// State COMPLETED / PENDING / REVERTED / DECLINED. Not verified from Revolut's
// own documentation (they do not publish the schema); one forum post reports
// semicolon-separated files, which the delimiter detection handles.
const REVOLUT_HEADERS = [
	"type",
	"product",
	"started date",
	"completed date",
	"description",
	"amount",
	"currency",
	"state",
];

function revolut(headers: string[], headerRow: number): Mapping | null {
	const h = headers.map(normaliseHeader);
	if (!REVOLUT_HEADERS.every((name) => h.includes(name))) return null;
	const at = (name: string) => h.indexOf(name);
	return {
		layout: "revolut",
		headerRow,
		// Started = when the card was used; Completed can be days later.
		date: at("started date"),
		amount: at("amount"),
		currency: at("currency"),
		description: [at("description")],
		type: at("type"),
		status: at("state"),
	};
}

// --- OTP Bank (headerless CSV from the internet bank) ------------------------
// PARTLY VERIFIED: the shape comes from a third-party integration's sample of a
// real OTP Bank CSV (Dativery, https://dativery.com/en/apps/otp-bank-csv):
// semicolon-separated, no header row, 13-15 fields, e.g.
//   "1176707623727875";T;-27680;HUF;20241002;20241002;;1204...;"<name>";"840420";;;AZONNALI ÁTUTALÁS;;
// Column meanings are inferred from that sample, not from OTP documentation:
//   0 transaction id · 1 T (terhelés = debit) / J (jóváírás = credit) · 2 signed
//   amount · 3 currency · 4 booking date YYYYMMDD · 5 value date · 7 partner
//   account · 8 partner name · 12 transaction type · 9-11, 13-14 free text.
// OTP's newer internet bank may also export with Hungarian headers; those are
// handled by the generic mapper below (header names there are ASSUMED).
function otpHeaderless(firstRow: string[]): Mapping | null {
	if (firstRow.length < 13) return null;
	const [, dir = "", amount = "", currency = "", booked = ""] = firstRow;
	if (!/^[TJ]$/i.test(dir)) return null;
	if (!/^\d{8}$/.test(booked) || !parseAmount(amount)) return null;
	if (!/^[A-Z]{3}$/i.test(currency)) return null;
	return {
		layout: "otp",
		headerRow: -1,
		date: 4,
		amount: 2,
		currency: 3,
		type: 1,
		// Partner name first (the merchant on card payments), then free text, then the type.
		description: [8, 9, 10, 11, 13, 14, 12].filter((i) => i < firstRow.length),
	};
}

// --- Generic mapper over header names (EN + HU) ---------------------------------
// Most specific synonyms first: the first header matching an earlier entry wins.
const SYNONYMS = {
	date: [
		"transaction date",
		"tranzakcio datuma",
		"started date",
		"date",
		"datum",
		"booking date",
		"konyveles datuma",
		"konyvelesi datum",
		"konyveles napja",
		"posting date",
		"completed date",
		"teljesites datuma",
		"value date",
		"erteknap",
	],
	time: ["time", "ido", "idopont"],
	amount: [
		"amount",
		"osszeg",
		"transaction amount",
		"tranzakcio osszege",
		"konyvelt osszeg",
		"value",
		"ertek",
	],
	debit: [
		"debit",
		"terheles",
		"money out",
		"paid out",
		"kiadas",
		"withdrawal",
		"terhelt osszeg",
	],
	credit: [
		"credit",
		"jovairas",
		"money in",
		"paid in",
		"bevetel",
		"deposit",
		"jovairt osszeg",
	],
	currency: ["currency", "devizanem", "deviza", "penznem", "ccy"],
	merchant: [
		"merchant",
		"kereskedo",
		"elfogado",
		"payee",
		"partner",
		"partner neve",
		"partner nev",
		"ellenoldali nev",
		"ellenoldal neve",
		"kedvezmenyezett",
		"kedvezmenyezett neve",
		"counterparty",
		"name",
		"nev",
		"description",
		"leiras",
		"megnevezes",
		"kozlemeny",
		"details",
		"transaction details",
		"narrative",
		"memo",
		"megjegyzes",
		"reference",
	],
	type: [
		"type",
		"tipus",
		"tranzakcio tipusa",
		"transaction type",
		"muvelet",
		"forgalom tipusa",
	],
	status: ["state", "status", "allapot", "statusz"],
} as const;

type Field = keyof typeof SYNONYMS;

function findColumns(headers: string[], field: Field, taken: Set<number>) {
	const h = headers.map(normaliseHeader);
	const found: number[] = [];
	for (const name of SYNONYMS[field]) {
		h.forEach((header, i) => {
			if (taken.has(i) || found.includes(i)) return;
			const words = ` ${header} `;
			if (header === name || (name.length > 3 && words.includes(` ${name} `)))
				found.push(i);
		});
	}
	return found;
}

/** Maps any header row whose names we recognise. Null when the basics are missing. */
export function mapGenericHeaders(
	headers: string[],
	headerRow: number,
): Mapping | null {
	const taken = new Set<number>();
	const pick = (field: Field) => {
		const i = findColumns(headers, field, taken)[0];
		if (i !== undefined) taken.add(i);
		return i;
	};
	// Order matters: claim the narrow fields before the broad "name"/"description".
	const date = pick("date");
	const time = pick("time");
	const debit = pick("debit");
	const credit = pick("credit");
	const amount = pick("amount");
	const currency = pick("currency");
	const status = pick("status");
	const type = pick("type");
	const description = findColumns(headers, "merchant", taken);
	if (date === undefined || !description.length) return null;
	if (amount === undefined && debit === undefined && credit === undefined)
		return null;
	return {
		layout: "generic",
		headerRow,
		date,
		time,
		amount,
		debit,
		credit,
		currency,
		description,
		type,
		status,
	};
}

/** A row that looks like data (has a date and an amount) is not a header. */
function looksLikeData(row: string[]) {
	return (
		row.some((c) => parseDate(c)) &&
		row.some((c) => /\d/.test(c) && parseAmount(c))
	);
}

/**
 * Finds the layout. Bank exports sometimes start with a few lines of account
 * details, so the header may be any of the first 10 records.
 */
export function detectLayout(records: string[][]): Mapping | null {
	const first = records[0];
	if (!first) return null;
	const otp = otpHeaderless(first);
	if (otp) return otp;
	for (let i = 0; i < Math.min(records.length, 10); i++) {
		const row = records[i] as string[];
		if (looksLikeData(row)) break;
		const known = revolut(row, i) ?? mapGenericHeaders(row, i);
		if (known) return known;
	}
	return null;
}

/** The likely header row for an unknown layout: the first non-data row with 2+ cells. */
export function guessHeaderRow(records: string[][]): number {
	for (let i = 0; i < Math.min(records.length, 10); i++) {
		const row = records[i] as string[];
		if (looksLikeData(row)) return -1;
		if (row.filter(Boolean).length >= 2) return i;
	}
	return -1;
}

/** Rejects a mapping (e.g. from an LLM) that points outside the columns. */
export function isValidMapping(m: Mapping, width: number): boolean {
	const cols = [
		m.date,
		m.time,
		m.amount,
		m.debit,
		m.credit,
		m.currency,
		m.type,
		m.status,
		...m.description,
	].filter((c): c is number => c !== undefined);
	return (
		cols.every((c) => Number.isInteger(c) && c >= 0 && c < width) &&
		m.description.length > 0 &&
		(m.amount !== undefined || m.debit !== undefined || m.credit !== undefined)
	);
}
