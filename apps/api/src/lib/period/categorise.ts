// Purchases that came in with no category (#238): bank and statement rows
// from shops the merchant list doesn't know ("Gozsdu Bar", "Foodpanda",
// "IKEA") would all read as "Other", and "where it went" would say nothing.
// Before a period is counted, each such shop gets a category once: by its
// own words first, then by the category model, and the answer is saved on
// every purchase from that shop. A payee that reads like a person, or one the
// user answered about, is never sent anywhere: "Who's this?" asks the user.
import { CATEGORY_PRESETS } from "@moosa/shared";
import { type Answer, decide } from "../decide";
import { fold } from "../import/normalise";
import { looksLikePerson } from "../money/store";

/** Shop words → category. Folded (no accents), lower case. */
export const SHOP_WORDS: [RegExp, string][] = [
	[
		/\b(wolt|foodora|foodpanda|netpincer|bolt food|uber ?eats|kiszallitas|delivery)\b/,
		"delivery",
	],
	[
		/\b(bar|pub|kert|kocsma|sorozo|borozo|brewery|beer|instant|fogas|cocktail|club|klub)\b/,
		"bars",
	],
	[
		/\b(kave|kavezo|coffee|espresso|cafe|caffe|roastery|starbucks|costa|tea ?house)\b/,
		"coffee",
	],
	[
		/\b(mcdonald|burger|kfc|subway|gyros|kebab|doner|pizza|pizzeria|hot ?dog|lango|street ?food|fast ?food)\b/,
		"fast_food",
	],
	[
		/\b(etterem|bisztro|bistro|restaurant|vendeglo|csarda|kifozde|trattoria|sushi|ramen|pho|thai|indian|kitchen|grill|menza|canteen)\b/,
		"restaurant",
	],
	[
		/\b(lidl|aldi|spar|tesco|auchan|penny|cba|coop|real|prima|match|abc|kisbolt|market|piac|groceries|grocery|elelmiszer|dm|rossmann|muller)\b/,
		"groceries",
	],
	[
		/\b(bkk|mav|volan|bolt|uber|taxi|fotaxi|mol bubi|bubi|lime|tier|parking|parkolas|benzin|mol|omv|shell|petrol|ryanair|wizz|flixbus)\b/,
		"transport",
	],
	[
		/\b(ikea|zara|h ?& ?m|hm|decathlon|media ?markt|emag|pepco|primark|reserved|mango|bershka|pull ?& ?bear|c ?& ?a|deichmann|ccc|jysk|pandora|apple store|alza|libri|bookline|amazon|aliexpress|temu|shein)\b/,
		"shopping",
	],
	[
		/\b(cinema|cinema city|mozi|ticket|jegy|eventim|steam|concert|koncert|szinhaz|theatre|museum|muzeum|bowling|escape)\b/,
		"entertainment",
	],
	[
		/\b(gym|fitness|edzo|uszoda|sport ?center|climbing|yoga|crossfit)\b/,
		"fitness",
	],
];

/** The category a shop's own words give, or null. */
export function categoryByWords(name: string): string | null {
	const words = fold(name).replace(/[^a-z0-9& ]+/g, " ");
	return SHOP_WORDS.find(([re]) => re.test(words))?.[1] ?? null;
}

export type Unsorted = { key: string; name: string };

export type AskModel = (
	name: string,
) => Promise<{ category: string; confidence: number } | null>;

/** The category model's guess for one shop name, null when it isn't sure. */
export const askModel: AskModel = async (name) => {
	const { category } = await decide({
		state: { merchant: name },
		questions: {
			category: {
				type: "choice",
				instructions:
					"Which spending category does this shop or service from a Hungarian bank statement belong to?",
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
	const a = category as Extract<Answer, { type: "choice" }>;
	return { category: a.choice, confidence: a.confidence };
};

export const MODEL_MIN_CONFIDENCE = 0.5;
export const MODEL_MAX_SHOPS = 12;
export const MODEL_BUDGET_MS = 3000;

/**
 * Categories for the shops: by words, then (for a few at a time, within a
 * time budget) by the model. Shops neither knows stay out of the result and
 * are tried again next time.
 */
export async function sortShops(
	shops: Unsorted[],
	ask: AskModel = askModel,
	budgetMs = MODEL_BUDGET_MS,
): Promise<Map<string, string>> {
	const out = new Map<string, string>();
	const left: Unsorted[] = [];
	for (const s of shops) {
		// Words are matched here and go nowhere, so a shop's own words win even
		// when its name could be a person's ("Espresso Embassy").
		const byWords = categoryByWords(s.name);
		if (byWords) out.set(s.key, byWords);
		else if (!looksLikePerson(s.name)) left.push(s);
	}
	if (left.length === 0) return out;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<"late">((resolve) => {
		timer = setTimeout(() => resolve("late"), budgetMs);
	});
	const asked = left.slice(0, MODEL_MAX_SHOPS).map(async (s) => {
		const a = await ask(s.name).catch(() => null);
		if (
			a &&
			a.category !== "other" &&
			a.confidence >= MODEL_MIN_CONFIDENCE &&
			(CATEGORY_PRESETS as readonly string[]).includes(a.category)
		)
			out.set(s.key, a.category);
	});
	try {
		await Promise.race([Promise.all(asked), late]);
	} finally {
		clearTimeout(timer);
	}
	return new Map(out);
}
