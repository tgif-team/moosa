// Bank entries -> purchases, through the CSV importer's rules, so both routes
// agree on what is spending, a transfer or a fixed cost.
import { createHash } from "node:crypto";
import type { Mapping } from "../import/layout";
import { type Candidate, normalise } from "../import/normalise";
import type { EbTransaction } from "./client";

export const hash = (text: string) =>
	createHash("sha256").update(text).digest("hex");

const MAPPING: Mapping = {
	layout: "bank",
	headerRow: 0,
	date: 0,
	description: [1, 2],
	amount: 3,
	currency: 4,
	type: 5,
	status: 6,
};
const HEADER = [
	"date",
	"merchant",
	"memo",
	"amount",
	"currency",
	"type",
	"status",
];

// ISO 18245 merchant category codes, for merchants our name rules don't know.
const MCC: Record<string, string> = {
	"4111": "transport",
	"4121": "transport",
	"4131": "transport",
	"5411": "groceries",
	"5441": "groceries",
	"5462": "groceries",
	"5499": "groceries",
	"5541": "transport",
	"5542": "transport",
	"5611": "shopping",
	"5621": "shopping",
	"5651": "shopping",
	"5661": "shopping",
	"5691": "shopping",
	"5732": "shopping",
	"5812": "restaurant",
	"5813": "bars",
	"5814": "fast_food",
	"5942": "shopping",
	"7832": "entertainment",
	"7922": "entertainment",
	"7941": "fitness",
	"7997": "fitness",
};

const merchantOf = (t: EbTransaction) => {
	const other = t.credit_debit_indicator === "CRDT" ? t.debtor : t.creditor;
	return (
		other?.name?.trim() || (t.remittance_information ?? []).join(" ").trim()
	);
};

/** Stable per account across refreshes, with or without a bank reference. */
export function refHashes(entries: EbTransaction[]): string[] {
	const seen = new Map<string, number>();
	return entries.map((t) => {
		const base = t.entry_reference
			? `ref|${t.entry_reference}`
			: [
					t.transaction_date ?? t.booking_date ?? t.value_date,
					t.transaction_amount.amount,
					t.transaction_amount.currency,
					t.credit_debit_indicator,
					merchantOf(t),
					(t.remittance_information ?? []).join(" "),
				].join("|");
		const nth = (seen.get(base) ?? 0) + 1;
		seen.set(base, nth);
		return hash(`${base}|${nth}`);
	});
}

export type BankPurchase = Candidate & { refHash: string; pending: boolean };

// A card payment shows as pending (or a hold) first, booked later. Cancelled,
// rejected and scheduled entries are not purchases.
const PENDING = new Set(["PDNG", "HOLD"]);
const SPENT = (status: string) => status === "BOOK" || PENDING.has(status);

export function toPurchases(entries: EbTransaction[]): BankPurchase[] {
	const refs = refHashes(entries);
	const rows = entries.map((t) => {
		const abs = Math.abs(Number(t.transaction_amount.amount));
		const out = t.credit_debit_indicator === "DBIT";
		return [
			// When the card was used, if the bank says; booking can be days later.
			(t.transaction_date ?? t.booking_date ?? t.value_date ?? "").slice(0, 10),
			merchantOf(t),
			(t.remittance_information ?? []).join(" "),
			`${out ? "-" : ""}${abs.toFixed(2)}`,
			t.transaction_amount.currency,
			// Unknown direction stays empty and counts as unreadable.
			t.credit_debit_indicator ?? "",
			SPENT(t.status ?? "BOOK") ? "booked" : "cancelled",
		];
	});
	return normalise([HEADER, ...rows], MAPPING).candidates.map((c) => {
		const i = c.row as number;
		const mcc = entries[i]?.merchant_category_code ?? "";
		return {
			...c,
			category: c.category ?? MCC[mcc] ?? null,
			refHash: refs[i] as string,
			pending: PENDING.has(entries[i]?.status ?? ""),
		};
	});
}
