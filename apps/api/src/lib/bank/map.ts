// Bank entries -> purchases, through the CSV importer's rules, so both routes
// agree on what is spending, a transfer or a fixed cost.
import { createHash } from "node:crypto";
import { isSaving, savingDestination } from "../categorise/savings";
import type { Mapping } from "../import/layout";
import {
	type Candidate,
	FIXED_CATEGORIES,
	fold,
	merchantKey,
	normalise,
	OWN_MOVEMENT,
	scrubDescription,
	tidyMerchant,
} from "../import/normalise";
import { toInstant } from "../import/values";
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
	"5912": "health",
	"8011": "health",
	"8021": "health",
	"8043": "health",
	"8099": "health",
	"5941": "fitness",
	"5311": "shopping",
	"5331": "shopping",
	"5811": "restaurant",
	"4789": "transport",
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

export type BankPurchase = Candidate & {
	refHash: string;
	pending: boolean;
	/** The account's balance right after it, when the bank gives one (#307). */
	balanceAfter: string | null;
};

/** The bank's balance after an entry, as a plain amount, or null. */
export function balanceAfterOf(t: EbTransaction | undefined): string | null {
	const raw = t?.balance_after_transaction?.amount;
	if (raw === undefined || raw === null || raw === "") return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n.toFixed(2) : null;
}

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
		const known = entries[i]?.moosa_category;
		return {
			...c,
			category: known ?? c.category ?? MCC[mcc] ?? null,
			fixedCost: c.fixedCost || FIXED_CATEGORIES.has(known ?? ""),
			refHash: refs[i] as string,
			pending: PENDING.has(entries[i]?.status ?? ""),
			balanceAfter: balanceAfterOf(entries[i]),
		};
	});
}

export type BankIncome = {
	refHash: string;
	amount: string;
	currency: string;
	/** Who paid, as the bank names them; shown to the user only. */
	payerName: string | null;
	payerKey: string;
	category: string | null;
	occurredAt: Date;
	/** The account's balance right after it, when the bank gives one (#307). */
	balanceAfter: string | null;
};

// Words that say what money in is; anything else is asked about (#199).
const INCOME_RULES: [RegExp, string][] = [
	[/salary|wage|payroll|munkaber|\bber\b|berjovairas/, "salary"],
	[/osztondij|scholarship|stipendium/, "scholarship"],
	[/refund|visszaterites|cashback|chargeback|jovairas visszautalas/, "refund"],
	[/\binterest\b|\bkamat/, "interest"],
];

/**
 * Booked money in from someone else. Movements between the user's own pots
 * (exchange, top-up, savings) are left out, as in the purchase importer.
 */
export function toIncomes(entries: EbTransaction[]): BankIncome[] {
	const refs = refHashes(entries);
	return entries.flatMap((t, i) => {
		if (t.credit_debit_indicator !== "CRDT") return [];
		if ((t.status ?? "BOOK") !== "BOOK") return [];
		const cents = Math.round(
			Math.abs(Number(t.transaction_amount.amount)) * 100,
		);
		if (!cents) return [];
		const name = t.debtor?.name?.trim() || null;
		const memo = (t.remittance_information ?? []).join(" ").trim();
		const text = fold(`${name ?? ""} ${memo}`);
		const saving = isSaving(text)
			? savingDestination(
					[name ?? "", memo].filter((t) => isSaving(fold(t))).join(" "),
				)
			: null;
		if (!saving && OWN_MOVEMENT.test(text)) return [];
		const payerName = saving
			? saving.name
			: name
				? name.slice(0, 80)
				: memo
					? tidyMerchant(scrubDescription(memo))
					: null;
		const payerKey =
			saving?.key ||
			merchantKey({
				merchantName: payerName,
				merchantRaw: payerName ?? "unknown",
			}).slice(0, 80) ||
			"unknown";
		const day = (
			t.transaction_date ??
			t.booking_date ??
			t.value_date ??
			""
		).slice(0, 10);
		if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
		const rule = INCOME_RULES.find(([re]) => re.test(text));
		return [
			{
				refHash: refs[i] as string,
				amount: (cents / 100).toFixed(2),
				currency: t.transaction_amount.currency,
				payerName,
				payerKey,
				category: saving ? "from_savings" : (rule?.[1] ?? null),
				occurredAt: toInstant(day, "12:00"),
				balanceAfter: balanceAfterOf(t),
			},
		];
	});
}
