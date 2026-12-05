import { CATEGORY_PRESETS, type Goal, type Transaction } from "@moosa/shared";
import type { GoalMatch } from "./types";
import { hasWords, normalise, WEEKDAY_NAMES } from "./util";

/**
 * Deterministic goal matching: a goal phrase ("junk food", "Wolt") is turned
 * into category presets via simple synonyms plus its own keywords, which
 * are then compared with the purchase's category and merchant. The API can
 * replace this per transaction with AI-made matches (ScoreInput.goalMatches).
 */

const SYNONYMS: Record<string, string[]> = {
	fast_food: [
		"fast food",
		"junk food",
		"junk",
		"burger",
		"burgers",
		"mcdonalds",
		"mcdonald s",
		"kfc",
		"burger king",
		"subway",
		"pizza",
		"kebab",
		"gyros",
	],
	delivery: [
		"delivery",
		"deliveries",
		"takeaway",
		"take away",
		"takeout",
		"ordering in",
		"order in",
		"ordering food",
		"food delivery",
		"wolt",
		"foodora",
		"bolt food",
	],
	restaurant: [
		"restaurant",
		"restaurants",
		"eating out",
		"dining out",
		"bistro",
		"etterem",
		"a proper meal",
		"proper meal",
	],
	groceries: [
		"groceries",
		"grocery",
		"supermarket",
		"cooking",
		"cook at home",
		"home cooked",
		"healthy food",
		"healthier food",
		"healthy meal",
		"spar",
		"tesco",
		"lidl",
		"aldi",
		"penny",
		"auchan",
		"cba",
	],
	coffee: ["coffee", "coffees", "cafe", "starbucks", "costa", "kave"],
	bars: [
		"bar",
		"bars",
		"drinks",
		"drinking",
		"alcohol",
		"beer",
		"pub",
		"pubs",
		"going out",
		"night out",
		"nights out",
		"party",
		"partying",
	],
	transport: ["transport", "taxi", "taxis", "uber", "bkv", "bus", "metro"],
	shopping: [
		"shopping",
		"clothes",
		"things i don t need",
		"stuff i don t need",
		"online shopping",
		"amazon",
		"shein",
		"temu",
		"zara",
	],
	entertainment: [
		"entertainment",
		"cinema",
		"movies",
		"games",
		"gaming",
		"concert",
		"concerts",
		"streaming",
	],
	fitness: ["fitness", "gym", "protein", "supplements", "sport", "sports"],
};

/** Merchant names that identify a category even when the purchase has none. */
const BRANDS: Record<string, string[]> = {
	fast_food: [
		"mcdonalds",
		"mcdonald s",
		"kfc",
		"burger king",
		"subway",
		"pizza hut",
		"dominos",
	],
	delivery: ["wolt", "foodora", "bolt food"],
	groceries: ["spar", "tesco", "lidl", "aldi", "penny", "auchan", "cba"],
	coffee: ["starbucks", "costa"],
	transport: ["bkv", "uber"],
	shopping: ["amazon", "shein", "temu", "zara"],
};

const STOPWORDS = new Set(
	"and or the a an on in at of for to my i me less more than food money spend spending buy buying stuff things day days week weeks month after before".split(
		" ",
	),
);

export type GoalPhrase = {
	categories: Set<string>;
	keywords: string[];
	/** The phrase as a category name, for those outside the presets ("canteen"). */
	exact?: string;
};

export function parsePhrase(phrase: string): GoalPhrase {
	const text = normalise(phrase);
	const categories = new Set<string>();
	for (const preset of CATEGORY_PRESETS) {
		const names = [normalise(preset), ...(SYNONYMS[preset] ?? [])];
		if (names.some((n) => hasWords(text, n))) categories.add(preset);
	}
	const keywords = text
		.split(" ")
		.filter((w) => w.length >= 4 && !STOPWORDS.has(w));
	return { categories, keywords, exact: text.replace(/ /g, "_") };
}

const categoryOf = (t: Transaction) =>
	t.category ? normalise(t.category).replace(/ /g, "_") : null;

const merchantOf = (t: Transaction) =>
	normalise(`${t.merchantName ?? ""} ${t.merchantRaw}`);

/**
 * How a goal phrase matches a purchase: "strong" on its category or a known
 * brand, "weak" on one of the phrase's own words in the merchant name only
 * (a guess, so AI goal matching may decide those again), null not at all.
 */
export type MatchStrength = "strong" | "weak";

export function phraseStrength(
	p: GoalPhrase,
	t: Transaction,
): MatchStrength | null {
	const cat = categoryOf(t);
	if (cat && (p.categories.has(cat) || cat === p.exact)) return "strong";
	const merchant = merchantOf(t);
	for (const c of p.categories) {
		if ((BRANDS[c] ?? []).some((b) => hasWords(merchant, b))) return "strong";
	}
	return p.keywords.some((k) => hasWords(merchant, k)) ? "weak" : null;
}

export function phraseMatches(p: GoalPhrase, t: Transaction): boolean {
	return phraseStrength(p, t) !== null;
}

/**
 * The purchase's known category: its own if it is a preset other than
 * "other", else from a known brand, else null.
 */
export function knownCategory(t: Transaction): string | null {
	const cat = categoryOf(t);
	if (
		cat &&
		cat !== "other" &&
		(CATEGORY_PRESETS as readonly string[]).includes(cat)
	)
		return cat;
	const merchant = merchantOf(t);
	for (const [c, brands] of Object.entries(BRANDS)) {
		if (brands.some((b) => hasWords(merchant, b))) return c;
	}
	return null;
}

export type MatchSide = "subject" | "avoid" | "prefer";

/** For one transaction: goalId → the side it falls on (limit subject, swap avoid or prefer). */
export function matchGoals(
	t: Transaction,
	goals: Goal[],
	phrases: Map<string, GoalPhrase>,
	override?: GoalMatch[],
): Map<string, MatchSide> {
	const out = new Map<string, MatchSide>();
	if (override) {
		for (const m of override) {
			const goalId = typeof m === "string" ? m : m.goalId;
			const goal = goals.find((g) => g.id === goalId);
			if (!goal || goal.type === "save_toward") continue;
			const side: MatchSide =
				goal.type === "limit"
					? "subject"
					: typeof m === "string"
						? "avoid"
						: m.side;
			out.set(goalId, side);
		}
		return out;
	}
	for (const g of goals) {
		if (g.type === "limit") {
			const p = phrases.get(`${g.id}:subject`);
			if (p && phraseMatches(p, t)) out.set(g.id, "subject");
		} else if (g.type === "swap") {
			const avoid = phrases.get(`${g.id}:avoid`);
			const prefer = phrases.get(`${g.id}:prefer`);
			if (avoid && phraseMatches(avoid, t)) out.set(g.id, "avoid");
			else if (prefer && phraseMatches(prefer, t)) out.set(g.id, "prefer");
		}
	}
	return out;
}

export function goalPhrases(goals: Goal[]): Map<string, GoalPhrase> {
	const m = new Map<string, GoalPhrase>();
	for (const g of goals) {
		if (g.type === "limit") m.set(`${g.id}:subject`, parsePhrase(g.subject));
		if (g.type === "swap") {
			m.set(`${g.id}:avoid`, parsePhrase(g.avoid));
			m.set(`${g.id}:prefer`, parsePhrase(g.prefer));
		}
	}
	return m;
}

export type SwapSituation = {
	workout: boolean;
	longDay: boolean;
	deadline: boolean;
	night: boolean;
	weekend: boolean;
	/** Named weekdays, 0 = Monday. */
	weekdays: number[];
	/** Times of day, as `lib/context.ts` names them. */
	bands: ("morning" | "afternoon" | "evening")[];
};

/**
 * Which day features a swap's situation names. None named means "any day".
 * Weekdays and times of day are read only when none of the older features is
 * named, so a situation such as "gym on Fridays" keeps meaning gym days.
 */
export function parseSituation(situation: string): SwapSituation {
	const s = normalise(situation);
	const any = (...ws: string[]) => ws.some((w) => hasWords(s, w));
	const features = {
		workout: any("gym", "workout", "workouts", "training", "train", "sport"),
		longDay: any("long day", "long days", "busy day", "busy days", "classes"),
		deadline: any("deadline", "deadlines", "exam", "exams", "studying"),
		night: any("night", "late", "nights", "evening"),
		weekend: any("weekend", "weekends", "saturday", "sunday"),
	};
	// "evenings" is a time of day; next to an older feature it means night.
	if (Object.values(features).some(Boolean))
		return {
			...features,
			night: features.night || any("evenings"),
			weekdays: [],
			bands: [],
		};
	return {
		...features,
		weekdays: WEEKDAY_NAMES.flatMap((name, i) => {
			const day = name.toLowerCase();
			return any(day, `${day}s`) ? [i] : [];
		}),
		bands: (["morning", "afternoon", "evening"] as const).filter((band) =>
			any(`${band}s`),
		),
	};
}
