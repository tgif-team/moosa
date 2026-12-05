import { CATEGORY_PRESETS } from "@moosa/shared";
import { decide } from "./decide";

// Revolut format is ASSUMED: "Paid 3 490 Ft at Burger King".
// OTP formats are real (4 Dec 2026): "-1 140 Ft értékben sikeresen vásároltál a N&T SZUPER DISZKONT kereskedőnél."
//   online: "-102,30 EUR értékben sikeresen vásároltál a(z) ANTHROPIC* CLAUDE SUB webshopjában."

const AMOUNT = String.raw`(\d{1,3}(?:[ \u00a0.]\d{3}){1,3}|\d{1,12})(?:,(\d{1,2}))?\s*(Ft|[A-Z]{3})`;
const FORMATS = [
	new RegExp(String.raw`Paid\s+${AMOUNT}\s+at\s+(.+?)\s*$`, "i"),
	new RegExp(
		String.raw`-\s*${AMOUNT}\s+értékben\s+sikeresen\s+vásároltál\s+a(?:z|\(z\))?\s+(.+?)\s+(?:kereskedőnél|webshopjában)`,
		"i",
	),
];

const MERCHANTS: [RegExp, string, string][] = [
	[/\bBK\b|BURGER ?KING/i, "Burger King", "fast_food"],
	[/MCDONALD/i, "McDonald's", "fast_food"],
	[/\bKFC\b/i, "KFC", "fast_food"],
	[/WOLT/i, "Wolt", "delivery"],
	[/FOODORA/i, "Foodora", "delivery"],
	[/SPAR\b/i, "Spar", "groceries"],
	[/LIDL/i, "Lidl", "groceries"],
	[/ALDI/i, "Aldi", "groceries"],
	[/TESCO/i, "Tesco", "groceries"],
	[/AUCHAN/i, "Auchan", "groceries"],
	[/\bPENNY\b/i, "Penny", "groceries"],
	[/STARBUCKS/i, "Starbucks", "coffee"],
	[/COSTA/i, "Costa Coffee", "coffee"],
	[/SZIMPLA/i, "Szimpla Kert", "bars"],
	[/\bBKK\b/i, "BKK", "transport"],
	[/\bM[AÁ]V\b/i, "MÁV", "transport"],
	[/UBER\s*\*?\s*EATS/i, "Uber Eats", "delivery"],
	[/\bUBER\b/i, "Uber", "transport"],
	[/BOLT\s*FOOD/i, "Bolt Food", "delivery"],
	[/^BOLT\b|BOLT\.EU/i, "Bolt", "transport"],
];

export function cleanMerchant(raw: string) {
	const match = MERCHANTS.find(([pattern]) => pattern.test(raw));
	return {
		merchantName: match?.[1] ?? null,
		category: match?.[2] ?? null,
	};
}

export async function categorize(merchantRaw: string) {
	const { category } = await decide({
		state: { merchant: merchantRaw },
		questions: {
			category: {
				type: "choice",
				instructions:
					"Which spending category does this card merchant from a Hungarian bank notification belong to?",
				criteria: Object.fromEntries(CATEGORY_PRESETS.map((c) => [c, null])),
			},
		},
		fallback: {
			category: {
				type: "choice",
				choice: "other",
				confidence: 0,
				probabilities: {},
			},
		},
	});
	return category.confidence >= 0.3 ? category.choice : "other";
}

/**
 * The category of an injected notification: the name rules first, then the
 * decision model. The merchant text goes to it only while "Let the AI read
 * your purchase details" is on (#141); off, a merchant the rules don't know
 * stays without a category, like a bank purchase the rules can't place.
 */
export async function notificationCategory(
	parsed: { merchantRaw: string; category: string | null },
	aiOn: () => Promise<boolean>,
	ask: typeof categorize = categorize,
): Promise<string | null> {
	if (parsed.category) return parsed.category;
	return (await aiOn()) ? ask(parsed.merchantRaw) : null;
}

/** Returns null for anything that is not a recognised purchase notification. */
export function parseNotification(text: string) {
	for (const format of FORMATS) {
		const match = format.exec(text.trim());
		if (!match) continue;
		const [, whole = "", fraction, unit = "", merchantRaw = ""] = match;
		const digits = whole.replace(/\D/g, "");
		return {
			amount: fraction ? `${digits}.${fraction}` : digits,
			currency: unit.toLowerCase() === "ft" ? "HUF" : unit.toUpperCase(),
			merchantRaw,
			...cleanMerchant(merchantRaw),
		};
	}
	return null;
}
