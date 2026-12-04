// ASSUMED formats: not yet checked against real Revolut or OTP notifications.
//   Revolut: "Paid 3 490 Ft at Burger King"
//   OTP:     "Vásárlás: 3.490 Ft; BK 0423 BUDAPEST"

const AMOUNT = String.raw`(\d{1,3}(?:[ \u00a0.]\d{3})+|\d+)(?:,(\d{1,2}))?\s*(Ft|HUF)`;
const FORMATS = [
	new RegExp(String.raw`Paid\s+${AMOUNT}\s+at\s+(.+?)\s*$`, "i"),
	new RegExp(String.raw`Vásárlás:\s*${AMOUNT}\s*;\s*([^;]+?)\s*(?:;|$)`, "i"),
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
	[/COSTA/i, "Costa Coffee", "coffee"],
	[/SZIMPLA/i, "Szimpla Kert", "bars"],
	[/\bBKK\b/i, "BKK", "transport"],
	[/BOLT/i, "Bolt", "transport"],
];

export function cleanMerchant(raw: string) {
	const match = MERCHANTS.find(([pattern]) => pattern.test(raw));
	return {
		merchantName: match?.[1] ?? null,
		category: match?.[2] ?? null,
	};
}

/** Returns null for anything that is not a recognised purchase notification. */
export function parseNotification(text: string) {
	for (const format of FORMATS) {
		const match = format.exec(text.trim());
		if (!match) continue;
		const [, whole = "", fraction, , merchantRaw = ""] = match;
		const digits = whole.replace(/\D/g, "");
		return {
			amount: fraction ? `${digits}.${fraction}` : digits,
			currency: "HUF",
			merchantRaw,
			...cleanMerchant(merchantRaw),
		};
	}
	return null;
}
