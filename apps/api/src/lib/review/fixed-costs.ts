import type { Transaction } from "@moosa/shared";
import { localParts, median, normalise } from "../score/util";

/**
 * Fixed costs (rent, bills, phone, subscriptions, insurance) are left out
 * of flexible spending (docs/SCORE.md). The database has no fixed-cost
 * flag, so they are detected here, deterministically:
 *
 * 1. the category is a fixed-cost category, or
 * 2. the merchant name contains a known fixed-cost keyword, or
 * 3. the same merchant charges about monthly (25–36 days apart) with
 *    amounts within ±10% of its median, at least twice, and is not in an
 *    everyday category (food, drinks, transport), where two similar
 *    purchases a month apart are a coincidence, not a bill.
 */

export const FIXED_CATEGORIES = [
	"rent",
	"housing",
	"utilities",
	"utility",
	"bills",
	"phone",
	"mobile",
	"internet",
	"subscription",
	"subscriptions",
	"insurance",
	// #199: a person payment the user marked as not spending.
	"transfer",
	"saved",
];

/** Whole-word (normalised) merchant keywords. */
export const FIXED_MERCHANT_KEYWORDS = [
	// rent and housing
	"rent",
	"alberlet",
	"berleti dij",
	"kozos koltseg",
	"lakber",
	// utilities
	"mvm",
	"elmu",
	"emasz",
	"fogaz",
	"fotav",
	"nkm",
	"eon",
	"e on",
	"dijbeszedo",
	"vizmuvek",
	// phone and internet
	"telekom",
	"vodafone",
	"yettel",
	"telenor",
	"digi",
	"upc",
	"one hu",
	// subscriptions
	"spotify",
	"netflix",
	"hbo",
	"max com",
	"disney",
	"youtube premium",
	"apple com bill",
	"icloud",
	"google storage",
	"amazon prime",
	"skyshowtime",
	"chatgpt",
	"openai",
	// insurance
	"insurance",
	"biztosito",
	"biztositas",
	"allianz",
	"generali",
	"groupama",
	"uniqa",
	"aegon",
	"k h biztosito",
];

/** Categories never treated as recurring bills by rule 3. */
export const EVERYDAY_CATEGORIES = [
	"groceries",
	"coffee",
	"canteen",
	"restaurant",
	"fast_food",
	"delivery",
	"bars",
	"transport",
];

const RECURRING_MIN_GAP_DAYS = 25;
const RECURRING_MAX_GAP_DAYS = 36;
const RECURRING_AMOUNT_TOLERANCE = 0.1;

const DAY_MS = 86_400_000;

function merchantText(t: Transaction): string {
	return normalise(`${t.merchantName ?? ""} ${t.merchantRaw}`);
}

/** Same merchant across charges: the name if known, else the raw text without digits. */
function merchantKey(t: Transaction): string {
	const base = t.merchantName ?? t.merchantRaw;
	return normalise(base)
		.replace(/[0-9]+/g, " ")
		.replace(/\s+/g, " ")
		.trim();
}

function hasKeyword(text: string): boolean {
	const padded = ` ${text} `;
	return FIXED_MERCHANT_KEYWORDS.some((k) => padded.includes(` ${k} `));
}

const categoryKey = (c: string | null) =>
	c ? normalise(c).replace(/ /g, "_") : null;

/** The ids of fixed-cost transactions, in input order. */
export function detectFixedCosts(
	transactions: Transaction[],
	timeZone = "Europe/Budapest",
): string[] {
	const fixed = new Set<string>();
	const fixedCats = new Set(FIXED_CATEGORIES);
	const everyday = new Set(EVERYDAY_CATEGORIES);
	const byMerchant = new Map<string, Transaction[]>();

	for (const t of transactions) {
		const cat = categoryKey(t.category);
		if ((cat && fixedCats.has(cat)) || hasKeyword(merchantText(t))) {
			fixed.add(t.id);
			continue;
		}
		if (cat && everyday.has(cat)) continue;
		const key = merchantKey(t);
		if (!key) continue;
		const list = byMerchant.get(key) ?? [];
		list.push(t);
		byMerchant.set(key, list);
	}

	for (const list of byMerchant.values()) {
		if (list.length < 2) continue;
		const sorted = [...list].sort((a, b) =>
			a.occurredAt.localeCompare(b.occurredAt),
		);
		const days = sorted.map((t) =>
			Date.parse(`${localParts(t.occurredAt, timeZone).date}T00:00:00Z`),
		);
		const monthly = days.slice(1).every((d, i) => {
			const gap = (d - days[i]) / DAY_MS;
			return gap >= RECURRING_MIN_GAP_DAYS && gap <= RECURRING_MAX_GAP_DAYS;
		});
		if (!monthly) continue;
		const amounts = sorted.map((t) => Number(t.money.amount));
		const mid = median(amounts) ?? 0;
		const steady = amounts.every(
			(a) => Math.abs(a - mid) <= mid * RECURRING_AMOUNT_TOLERANCE,
		);
		if (steady) for (const t of sorted) fixed.add(t.id);
	}

	return transactions.filter((t) => fixed.has(t.id)).map((t) => t.id);
}
