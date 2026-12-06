// Parsed rows -> purchases ready to store. Spending only: income and
// transfers are counted and dropped. Fixed costs are flagged (the score
// excludes them, docs/SCORE.md "Spending rhythm").
import { cleanMerchant } from "../categorise/brands";
import { isSaving, savingDestination } from "../categorise/savings";
import type { Mapping } from "./layout";
import {
	type DateOrder,
	type DecimalMark,
	detectDateOrder,
	detectDecimalMark,
	localDay,
	parseAmount,
	parseCurrency,
	parseDate,
	toInstant,
} from "./values";

export type Candidate = {
	cents: number;
	amount: string;
	currency: string;
	merchantRaw: string;
	merchantName: string | null;
	category: string | null;
	occurredAt: Date;
	day: string;
	dateOnly: boolean;
	fixedCost: boolean;
	/** Index among the data rows, so a caller can find the source entry. */
	row?: number;
};

/** Money in from someone else (#199): kept as context, never scored. */
export type IncomeCandidate = {
	cents: number;
	amount: string;
	currency: string;
	/** Shown to the user only, never to an AI. */
	payerName: string | null;
	payerKey: string;
	category: string | null;
	occurredAt: Date;
	day: string;
};

export type Skipped = {
	income: number;
	transfers: number;
	notCompleted: number;
	unparsable: number;
};

export type Normalised = {
	candidates: Candidate[];
	incomes: IncomeCandidate[];
	skipped: Skipped;
	period: { from: string; to: string } | null;
	/** True when no currency was found anywhere and HUF was assumed. */
	currencyAssumed: boolean;
};

const DEFAULT_CURRENCY = "HUF";

const COMPLETED =
	/^(completed|complete|booked|posted|done|teljesitett|teljesult|teljesitve|konyvelt|konyvelve|sikeres)$/i;
const DEBIT = /^(t|d|dr|dbit|debit|terheles|kiadas|out)$/i;
const CREDIT = /^(j|c|cr|crdt|credit|jovairas|bevetel|in)$/i;

// Movements between the user's own pots, currencies or cash: not purchases.
const TRANSFER_TYPE = /^(transfer|exchange|topup|atm)$/i;
const TRANSFER_TEXT =
	/exchanged? to|exchange|top.?up|feltoltes|pocket|vault|savings|megtakaritas|sajat szamla|atvezetes|own account|between accounts|\batm\b|keszpenz|cash withdrawal|penzfelvetel|atutalas|\butalas|transfer to|transfer from|payment from|befizetes/i;

const INCOME_TEXT =
	/salary|wage|payroll|munkaber|\bber\b|osztondij|scholarship|jovairas|refund|visszaterites|cashback|interest|kamat/;

// Words that say what money in is; anything else is asked about (#199).
// Same list as INCOME_RULES in lib/bank/map.ts (kept there to avoid editing it).
export const INCOME_RULES: [RegExp, string][] = [
	[/salary|wage|payroll|munkaber|\bber\b|berjovairas/, "salary"],
	[/osztondij|scholarship|stipendium/, "scholarship"],
	[/refund|visszaterites|cashback|chargeback|jovairas visszautalas/, "refund"],
	[/\binterest\b|\bkamat/, "interest"],
];

const OWN_MOVEMENT =
	/exchanged? to|exchange|top.?up|feltoltes|sajat szamla|atvezetes|own account|between accounts/i;

// Fixed costs by keyword: [pattern, category, display name or null].
const FIXED: [RegExp, string, string | null][] = [
	[/\brent\b|alberlet|lakber|berleti dij|kozos koltseg/i, "rent", null],
	[
		/\bmvm\b|elmu|emasz|fogaz|fotav|vizmu|dijbeszedo|e\.?on\b|\bengie\b|electricity|\bgas\b|water bill|utility/i,
		"utilities",
		null,
	],
	[
		/telekom|vodafone|yettel|telenor|\bdigi\b|\bone hungary\b|invitel|mobile plan|phone bill/i,
		"phone",
		null,
	],
	[
		/biztosit|insurance|allianz|generali|groupama|uniqa|\baegon\b|signal iduna/i,
		"insurance",
		null,
	],
	[
		/spotify|netflix|\bhbo\b|max\.com|disney|youtube premium|apple\.com|icloud|google (one|storage)|patreon|chatgpt|openai|amazon prime|prime video|\bxbox\b|playstation|adobe|microsoft 365|dropbox/i,
		"subscription",
		null,
	],
];
const FIXED_CATEGORIES = new Set([
	"rent",
	"utilities",
	"phone",
	"insurance",
	"subscription",
	// #199: a person payment the user marked as not spending.
	"transfer",
	"saved",
]);

const fold = (s: string) =>
	s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Removes card numbers, IBANs and long reference numbers before storing. */
export function scrubDescription(raw: string): string {
	return raw
		.replace(/\b[A-Z]{2}\d{2}[ \d]{10,}\b/g, " ")
		.replace(/[\dX*]{4,}[ -]?[\dX*]{2,}[ -]?[\dX*]{2,}[ -]?[\dX*]{2,}/gi, " ")
		.replace(/\d{6,}/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 200);
}

/** "LIDL 0087 BUDAPEST IX" -> "Lidl"; used when no merchant rule matches. */
export function tidyMerchant(raw: string): string | null {
	const words = raw
		.replace(/[*#_]+/g, " ")
		.replace(/\b(budapest|bp|hu|hun|hungary|magyarorszag)\b.*$/i, "")
		.split(/\s+/)
		.filter((w) => w && !/\d/.test(w) && w.length > 1);
	if (!words.length) return null;
	const name = words
		.slice(0, 3)
		.map((w) =>
			w.length <= 3 && w === w.toUpperCase()
				? w
				: w[0]?.toUpperCase() + w.slice(1).toLowerCase(),
		)
		.join(" ");
	return name.slice(0, 60);
}

export function categorise(description: string) {
	const known = cleanMerchant(description);
	const fixed = FIXED.find(([re]) => re.test(fold(description)));
	return {
		merchantName: known.merchantName ?? tidyMerchant(description),
		category: known.category ?? fixed?.[1] ?? null,
		fixedKeyword: Boolean(fixed),
	};
}

const toAmountString = (cents: number) => {
	const abs = Math.abs(cents);
	const whole = Math.floor(abs / 100);
	const frac = abs % 100;
	return frac ? `${whole}.${String(frac).padStart(2, "0")}` : String(whole);
};

const merchantKey = (c: { merchantName: string | null; merchantRaw: string }) =>
	fold(c.merchantName ?? c.merchantRaw).replace(/[^a-z0-9]/g, "");

/**
 * Recurring bills: the same merchant charged two or more times, roughly a
 * month apart (25-35 days), each within ±10% of the usual amount.
 */
export function flagRecurring(candidates: Candidate[]): void {
	const groups = new Map<string, Candidate[]>();
	for (const c of candidates) {
		const key = `${merchantKey(c)}|${c.currency}`;
		groups.set(key, [...(groups.get(key) ?? []), c]);
	}
	for (const list of groups.values()) {
		if (list.length < 2) continue;
		const sorted = [...list].sort(
			(a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
		);
		const amounts = sorted.map((c) => Math.abs(c.cents)).sort((a, b) => a - b);
		const median = amounts[Math.floor(amounts.length / 2)] as number;
		const steady = amounts.every((a) => Math.abs(a - median) <= median * 0.1);
		const monthly = sorted.every((c, i) => {
			if (i === 0) return true;
			const prev = sorted[i - 1] as Candidate;
			const days =
				(c.occurredAt.getTime() - prev.occurredAt.getTime()) / 86_400_000;
			return days >= 25 && days <= 35;
		});
		if (steady && monthly) for (const c of list) c.fixedCost = true;
	}
}

const cell = (row: string[], i: number | undefined) =>
	i === undefined ? "" : (row[i] ?? "").trim();

/** Turns the data rows of a file into purchases, given its column mapping. */
export function normalise(records: string[][], mapping: Mapping): Normalised {
	const rows = records.slice(mapping.headerRow + 1);
	const order: DateOrder = detectDateOrder(
		rows.map((r) => cell(r, mapping.date)),
	);
	const marks = (i: number | undefined): DecimalMark | null =>
		i === undefined ? null : detectDecimalMark(rows.map((r) => cell(r, i)));
	const amountMark = marks(mapping.amount);
	const debitMark = marks(mapping.debit);
	const creditMark = marks(mapping.credit);

	// With one amount column and no direction column, the file's own signs tell
	// us the convention: if anything is negative, negative means money out.
	// A file of only positive amounts is read as a list of purchases.
	const anyNegative =
		mapping.amount !== undefined &&
		rows.some(
			(r) => (parseAmount(cell(r, mapping.amount), amountMark)?.cents ?? 0) < 0,
		);

	const skipped: Skipped = {
		income: 0,
		transfers: 0,
		notCompleted: 0,
		unparsable: 0,
	};
	const candidates: Candidate[] = [];
	const incomes: IncomeCandidate[] = [];
	let from: string | null = null;
	let to: string | null = null;
	let currencySeen = false;

	for (const [index, row] of rows.entries()) {
		if (row.length === 1 && !row[0]) continue;
		const status = cell(row, mapping.status);
		if (status && !COMPLETED.test(fold(status).replace(/\s+/g, ""))) {
			skipped.notCompleted++;
			continue;
		}
		const parsedDate = parseDate(cell(row, mapping.date), order);
		if (!parsedDate) {
			skipped.unparsable++;
			continue;
		}
		let time = parsedDate.time;
		if (!time && mapping.time !== undefined) {
			const t = /^(\d{1,2}):(\d{2})/.exec(cell(row, mapping.time));
			if (t && Number(t[1]) < 24 && Number(t[2]) < 60)
				time = `${t[1]?.padStart(2, "0")}:${t[2]}`;
		}

		// Amount and direction.
		let cents: number | null = null;
		let outgoing: boolean | null = null;
		let assumedOutgoing = false;
		let cellCurrency: string | null = null;
		if (mapping.amount !== undefined) {
			const a = parseAmount(cell(row, mapping.amount), amountMark);
			if (a) {
				cents = Math.abs(a.cents);
				cellCurrency = a.currency;
				outgoing = anyNegative ? a.cents < 0 : true;
				assumedOutgoing = !anyNegative;
			}
		}
		if (cents === null || cents === 0) {
			const d = parseAmount(cell(row, mapping.debit), debitMark);
			const c = parseAmount(cell(row, mapping.credit), creditMark);
			if (d && d.cents !== 0) {
				cents = Math.abs(d.cents);
				outgoing = true;
				cellCurrency = d.currency;
			} else if (c && c.cents !== 0) {
				cents = Math.abs(c.cents);
				outgoing = false;
				cellCurrency = c.currency;
			}
		}
		const type = cell(row, mapping.type);
		const typeKey = fold(type).replace(/[\s_-]+/g, "");
		if (DEBIT.test(typeKey)) outgoing = true;
		else if (CREDIT.test(typeKey)) outgoing = false;
		else if (
			assumedOutgoing &&
			INCOME_TEXT.test(
				fold(mapping.description.map((i) => cell(row, i)).join(" ")),
			)
		)
			// No signs and no direction column: obvious income still is not a purchase.
			outgoing = false;
		if (cents === null || cents === 0 || outgoing === null) {
			skipped.unparsable++;
			continue;
		}

		// The row is a real, dated movement of money: it counts for the period.
		if (!from || parsedDate.date < from) from = parsedDate.date;
		if (!to || parsedDate.date > to) to = parsedDate.date;

		const texts = mapping.description.map((i) => cell(row, i));
		const description = texts.find((d) => /\p{L}/u.test(d)) ?? "";
		const folded = fold(`${type} ${texts.join(" ")}`);
		const fixed = FIXED.find(([re]) => re.test(folded));
		const transferish =
			TRANSFER_TYPE.test(typeKey) || TRANSFER_TEXT.test(folded);
		const savingText = [
			...new Set(texts.filter((t) => isSaving(fold(t)))),
		].join(" ");
		const saving = isSaving(folded) ? savingDestination(savingText) : null;
		if (!outgoing) {
			// Money in: from someone else is income; between own pots is a transfer.
			const own =
				!saving &&
				(/^(exchange|topup)$/.test(typeKey) || OWN_MOVEMENT.test(folded));
			if (own) {
				skipped.transfers++;
				continue;
			}
			skipped.income++;
			const payerName = saving
				? saving.name
				: tidyMerchant(scrubDescription(description));
			const currency =
				parseCurrency(cell(row, mapping.currency)) ?? cellCurrency ?? null;
			if (currency) currencySeen = true;
			const occurredAt = toInstant(parsedDate.date, time ?? "12:00");
			incomes.push({
				cents,
				amount: toAmountString(cents),
				currency: currency ?? DEFAULT_CURRENCY,
				payerName,
				payerKey:
					saving?.key ||
					merchantKey({
						merchantName: payerName,
						merchantRaw: payerName ?? "unknown",
					}).slice(0, 80) ||
					"unknown",
				category: saving
					? "from_savings"
					: (INCOME_RULES.find(([re]) => re.test(folded))?.[1] ?? null),
				occurredAt,
				day: localDay(occurredAt),
			});
			continue;
		}
		if (transferish && !fixed && !saving) {
			skipped.transfers++;
			continue;
		}
		// Rent or a bill paid by bank transfer is still spending. The other side
		// is often a private person, so store the kind of bill, not their name.
		const merchantRaw =
			transferish && !saving
				? `${(fixed?.[1] ?? "bill").replace(/^./, (c) => c.toUpperCase())} (bank transfer)`
				: scrubDescription(
						saving ? savingText || saving.name : description || type,
					);
		if (!merchantRaw) {
			skipped.unparsable++;
			continue;
		}
		const currency =
			parseCurrency(cell(row, mapping.currency)) ?? cellCurrency ?? null;
		if (currency) currencySeen = true;
		const named = categorise(merchantRaw);
		const merchantName = saving
			? named.category === "saved"
				? named.merchantName
				: saving.name
			: transferish
				? null
				: named.merchantName;
		const category = saving
			? "saved"
			: (named.category ?? (transferish ? (fixed?.[1] ?? null) : null));
		const occurredAt = toInstant(parsedDate.date, time ?? "12:00");
		candidates.push({
			row: index,
			cents,
			amount: toAmountString(cents),
			currency: currency ?? DEFAULT_CURRENCY,
			merchantRaw,
			merchantName,
			category,
			occurredAt,
			day: localDay(occurredAt),
			dateOnly: time === null,
			fixedCost: Boolean(fixed) || FIXED_CATEGORIES.has(category ?? ""),
		});
	}
	flagRecurring(candidates);
	return {
		candidates,
		incomes,
		skipped,
		period: from && to ? { from, to } : null,
		currencyAssumed: candidates.length > 0 && !currencySeen,
	};
}

export { FIXED_CATEGORIES, fold, merchantKey, OWN_MOVEMENT };
