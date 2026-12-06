export const BRANDS: readonly [RegExp, string, string][] = [
	[/FUSION BEFEKTET/i, "Burger King", "fast_food"],
	[/ANTHROPIC|CLAUDE\.AI/i, "Claude (Anthropic)", "subscription"],
	[/OPENAI|CHATGPT/i, "ChatGPT (OpenAI)", "subscription"],
	[/\bBK\b|BURGER ?KING/i, "Burger King", "fast_food"],
	[/MCDONALD/i, "McDonald's", "fast_food"],
	[/\bKFC\b/i, "KFC", "fast_food"],
	[/WOLT/i, "Wolt", "delivery"],
	[/FOODORA/i, "Foodora", "delivery"],
	[/\bINTERSPAR\b/i, "Interspar", "groceries"],
	[/SPAR\b/i, "Spar", "groceries"],
	[/LIDL/i, "Lidl", "groceries"],
	[/ALDI/i, "Aldi", "groceries"],
	[/TESCO/i, "Tesco", "groceries"],
	[/AUCHAN/i, "Auchan", "groceries"],
	[/\bPENNY\b/i, "Penny", "groceries"],
	[/\bCBA\b/i, "CBA", "groceries"],
	[/\bCOOP\b/i, "Coop", "groceries"],
	[/\bPR[IÍ]MA\b/i, "Príma", "groceries"],
	[/\bMATCH\b/i, "Match", "groceries"],
	[/STARBUCKS/i, "Starbucks", "coffee"],
	[/COSTA/i, "Costa Coffee", "coffee"],
	[/SZIMPLA/i, "Szimpla Kert", "bars"],
	[/\bBKK\b/i, "BKK", "transport"],
	[/\bM[AÁ]V\b/i, "MÁV", "transport"],
	[/UBER\s*\*?\s*EATS/i, "Uber Eats", "delivery"],
	[/\bUBER\b/i, "Uber", "transport"],
	[/BOLT\s*FOOD/i, "Bolt Food", "delivery"],
	[/^BOLT\b|BOLT\.EU/i, "Bolt", "transport"],
	[/\bBIOTECH ?USA\b/i, "Biotech USA", "fitness"],
	[/\bSCITEC\b/i, "Scitec Nutrition", "fitness"],
	[/\bMYPROTEIN\b/i, "Myprotein", "fitness"],
	[/\bGYMBEAM\b/i, "GymBeam", "fitness"],
	[/\bSUPERSHAPE\b/i, "Supershape", "fitness"],
	[/\bLIFE ?1\b/i, "Life1", "fitness"],
	[/\bFLEX ?GYM\b/i, "Flex Gym", "fitness"],
	[/\bGOLD'?S GYM\b/i, "Gold's Gym", "fitness"],
	[/\bMCFIT\b/i, "McFit", "fitness"],
	[/\bFITNESS ?PONT\b/i, "Fitness Pont", "fitness"],
	[/\bBENU\b/i, "BENU", "health"],
	[/\bPATIKA\b|\bGY[OÓ]GYSZERT[AÁ]R\b|\bPHARMA/i, "Pharmacy", "health"],
	[/\bVOL[AÁ]N/i, "Volánbusz", "transport"],
	[/\bFLIXBUS\b/i, "FlixBus", "transport"],
	[/\bFREE ?NOW\b/i, "Free Now", "transport"],
	[/\bLIME\b/i, "Lime", "transport"],
	[/\bMOL ?BUBI\b/i, "MOL Bubi", "transport"],
	[/\bMOL\b/i, "MOL", "transport"],
	[/\bOMV\b/i, "OMV", "transport"],
	[/\bSHELL\b/i, "Shell", "transport"],
	[/REVOLUT ?TRADING/i, "Revolut Trading", "saved"],
	[/TRADING ?212/i, "Trading 212", "saved"],
	[/\bLIGHTYEAR\b/i, "Lightyear", "saved"],
	[/INTERACTIVE ?BROKERS|\bIBKR\b/i, "Interactive Brokers", "saved"],
	[/\bXTB\b/i, "XTB", "saved"],
	[/\bETORO\b/i, "eToro", "saved"],
	[/\bDEGIRO\b/i, "DEGIRO", "saved"],
];

export function cleanMerchant(raw: string) {
	const match = BRANDS.find(([pattern]) => pattern.test(raw));
	return {
		merchantName: match?.[1] ?? null,
		category: match?.[2] ?? null,
	};
}

export function brandOf(...texts: (string | null | undefined)[]) {
	for (const text of texts) {
		if (!text) continue;
		const { merchantName, category } = cleanMerchant(text);
		if (merchantName && category) return { merchantName, category };
	}
	return null;
}

export function brandAtWordStart(raw: string) {
	for (const [pattern, merchantName, category] of BRANDS) {
		const at = pattern.exec(raw)?.index;
		if (
			at !== undefined &&
			(at === 0 || !/[\p{L}\p{N}]/u.test(raw[at - 1] ?? ""))
		)
			return { merchantName, category };
	}
	return null;
}
