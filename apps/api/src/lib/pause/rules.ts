// Deterministic MoosPause layer: infer a category, match it against the
// user's goals, and write one calm question. Pure functions, no I/O.
// This layer alone answers whenever the LLM is slow, down or absent.
import type { Goal, PauseAlignment } from "@moosa/shared";

export const PAUSE_CATEGORIES = [
	"fast_food",
	"delivery",
	"restaurant",
	"coffee",
	"groceries",
	"fitness",
	"furniture",
	"electronics",
	"clothing",
	"entertainment",
	"shopping",
	"other",
] as const;

export type PauseCategory = (typeof PAUSE_CATEGORIES)[number];

// Purchases that a savings goal can reasonably wait on.
const DISCRETIONARY = new Set<PauseCategory>([
	"fast_food",
	"delivery",
	"restaurant",
	"coffee",
	"furniture",
	"electronics",
	"clothing",
	"entertainment",
	"shopping",
]);

const LABELS: Record<PauseCategory, string> = {
	fast_food: "fast food",
	delivery: "food delivery",
	restaurant: "eating out",
	coffee: "coffee",
	groceries: "groceries",
	fitness: "fitness gear",
	furniture: "furniture",
	electronics: "electronics",
	clothing: "clothes",
	entertainment: "entertainment",
	shopping: "shopping",
	other: "this kind of purchase",
};

export const categoryLabel = (c: string): string =>
	(LABELS as Record<string, string>)[c] ?? c.replace(/_/g, " ");

// Hostname fragments, matched against the normalised site.
const SITE_RULES: [PauseCategory, string[]][] = [
	[
		"fast_food",
		[
			"mcdonalds",
			"burgerking",
			"kfc",
			"subway",
			"dominos",
			"pizzahut",
			"tacobell",
			"wendys",
			"fiveguys",
			"popeyes",
		],
	],
	[
		"delivery",
		[
			"wolt",
			"foodora",
			"foodpanda",
			"ubereats",
			"deliveroo",
			"doordash",
			"grubhub",
			"netpincer",
			"food.bolt",
			"just-eat",
			"justeat",
			"takeaway",
			"glovo",
		],
	],
	["coffee", ["starbucks", "costa"]],
	[
		"groceries",
		[
			"tesco",
			"auchan",
			"spar",
			"lidl",
			"aldi",
			"kifli",
			"rohlik",
			"penny",
			"cba.hu",
			"coop",
			"ocado",
			"instacart",
		],
	],
	[
		"fitness",
		[
			"myprotein",
			"gymbeam",
			"biotechusa",
			"scitec",
			"bodybuilding",
			"iherb",
			"decathlon",
			"builtlean",
		],
	],
	[
		"furniture",
		["ikea", "jysk", "wayfair", "kika", "xxxlutz", "momax", "westwing"],
	],
	[
		"electronics",
		[
			"mediamarkt",
			"alza",
			"apple.com",
			"bestbuy",
			"ipon",
			"edigital",
			"extreme-digital",
			"samsung",
		],
	],
	[
		"clothing",
		[
			"zara",
			"hm.com",
			"asos",
			"shein",
			"zalando",
			"aboutyou",
			"uniqlo",
			"primark",
			"reserved",
			"nike",
			"adidas",
		],
	],
	[
		"entertainment",
		["steampowered", "playstation", "ticketmaster", "eventim", "jegy.hu"],
	],
];

// Word prefixes (diacritics stripped), so Hungarian inflections still match:
// "feherje" matches "fehérjét", "burger" matches "burgert".
const TEXT_RULES: [PauseCategory, string[]][] = [
	[
		"fast_food",
		[
			"fast food",
			"fastfood",
			"junk food",
			"burger",
			"whopper",
			"big mac",
			"mcmenu",
			"mcdonald",
			"nugget",
			"fries",
			"pizza",
			"kebab",
			"gyros",
			"hot dog",
			"hotdog",
			"hamburger",
			"sult krumpli",
			"kfc",
			"burger king",
			"gyorskaja",
			"gyorsetterem",
		],
	],
	[
		"delivery",
		[
			"food delivery",
			"ordering food",
			"order food",
			"etelrendel",
			"etelkiszallit",
			"kajarendel",
			"kaja rendel",
		],
	],
	[
		"restaurant",
		["restaurant", "eating out", "eat out", "dining", "etterem", "etterm"],
	],
	["coffee", ["coffee", "kave", "latte", "cappuccino", "espresso"]],
	[
		"fitness",
		[
			"protein",
			"whey",
			"creatine",
			"kreatin",
			"feherje",
			"bcaa",
			"pre-workout",
			"preworkout",
			"gainer",
			"shaker",
			"dumbbell",
			"kettlebell",
			"sulyzo",
			"yoga mat",
			"jogamatrac",
			"resistance band",
			"gym",
			"edzes",
			"edzeni",
			"edzotermi",
			"konditerem",
			"workout",
			"fitness",
			"get fit",
			"fitt",
			"training",
			"muscle",
			"izom",
			"sport",
			"running shoe",
			"futocipo",
		],
	],
	[
		"furniture",
		[
			"couch",
			"sofa",
			"kanape",
			"armchair",
			"fotel",
			"wardrobe",
			"szekreny",
			"bookshelf",
			"konyvespolc",
			"mattress",
			"matrac",
			"bed frame",
			"agykeret",
			"dining table",
			"etkezoasztal",
			"desk",
			"iroasztal",
			"furniture",
			"butor",
		],
	],
	[
		"electronics",
		[
			"laptop",
			"notebook",
			"iphone",
			"smartphone",
			"okostelefon",
			"headphone",
			"fulhallgato",
			"earbud",
			"airpods",
			"tablet",
			"ipad",
			"monitor",
			"televizio",
			"playstation",
			"xbox",
			"nintendo",
			"camera",
			"kamera",
			"smartwatch",
			"okosora",
			"keyboard",
			"billentyuzet",
			"gadget",
			"kutyu",
			"electronics",
			"elektronika",
		],
	],
	[
		"clothing",
		[
			"t-shirt",
			"shirt",
			"polo",
			"jeans",
			"farmer",
			"dress",
			"jacket",
			"kabat",
			"dzseki",
			"sneaker",
			"shoes",
			"cipo",
			"hoodie",
			"pulover",
			"pulcsi",
			"nadrag",
			"trousers",
			"skirt",
			"szoknya",
			"clothes",
			"clothing",
			"ruha",
			"fashion",
			"divat",
		],
	],
	[
		"groceries",
		[
			"groceries",
			"grocery",
			"supermarket",
			"bevasarlas",
			"elelmiszer",
			"milk",
			"bread",
			"kenyer",
			"eggs",
			"tojas",
			"vegetable",
			"zoldseg",
			"fruit",
			"gyumolcs",
			"rice",
			"rizs",
			"yogurt",
			"joghurt",
			"banana",
			"banan",
			"cook",
			"cooking",
			"fozes",
			"fozni",
			"fozok",
			"home-cooked",
			"home cooked",
			"meal prep",
		],
	],
	[
		"entertainment",
		[
			"concert",
			"koncert",
			"ticket",
			"movie",
			"mozi",
			"video game",
			"subscription",
			"elofizetes",
			"streaming",
		],
	],
	[
		"shopping",
		["shopping", "online shopping", "impulse", "vasarlas", "webshop", "shein"],
	],
];

// Extra words that only make sense in goal text ("spend less on delivery");
// in cart item names they are noise ("Delivery fee" at IKEA).
const GOAL_TEXT_RULES: [PauseCategory, string[]][] = [
	[
		"delivery",
		[
			"delivery",
			"deliveries",
			"takeaway",
			"takeout",
			"take-away",
			"order in",
			"ordering in",
			"eating out",
			"eat out",
			"rendel",
			"hazhozszallit",
			"kiszallit",
			"wolt",
			"foodora",
		],
	],
	["fast_food", ["eating out", "eat out", "mcdonald", "meki"]],
	["restaurant", ["eating out", "eat out"]],
	["fitness", ["healthy", "healthier", "egeszseges"]],
];

// Priority for the single stored category when several tags match.
const PRIORITY: PauseCategory[] = [
	"fast_food",
	"delivery",
	"restaurant",
	"coffee",
	"fitness",
	"furniture",
	"electronics",
	"clothing",
	"groceries",
	"entertainment",
	"shopping",
];

export const normalizeText = (s: string): string =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/\s+/g, " ")
		.trim();

export const normalizeSite = (site: string): string => {
	const s = site.trim().toLowerCase();
	try {
		const host = new URL(s.includes("://") ? s : `https://${s}`).hostname;
		return host.replace(/^www\./, "") || s;
	} catch {
		return s.replace(/^www\./, "");
	}
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const hasWordPrefix = (text: string, kw: string): boolean =>
	new RegExp(`(^|[^a-z0-9])${escapeRe(kw)}`).test(text);

/** Category tags found in free text (item names, or goal words with `goal`). */
export function textTags(text: string, goal = false): Set<PauseCategory> {
	const t = normalizeText(text);
	const tags = new Set<PauseCategory>();
	if (!t) return tags;
	const rules = goal ? [...TEXT_RULES, ...GOAL_TEXT_RULES] : TEXT_RULES;
	for (const [cat, kws] of rules) {
		if (kws.some((kw) => hasWordPrefix(t, kw))) tags.add(cat);
	}
	return tags;
}

export type Categorized = { category: PauseCategory; tags: PauseCategory[] };

/** Infer what is being bought from the site and visible cart item names. */
export function inferCategory(
	site: string,
	itemNames: string[],
	pageTitle = "",
): Categorized {
	const host = normalizeSite(site).replace(/['’]/g, "");
	const tags = new Set<PauseCategory>();
	for (const [cat, frags] of SITE_RULES) {
		if (frags.some((f) => host.includes(f))) tags.add(cat);
	}
	const groceryShop = tags.has("groceries");
	for (const name of itemNames)
		for (const c of textTags(name)) {
			// Frozen pizza at a supermarket is groceries, not fast food.
			if (groceryShop && (c === "fast_food" || c === "delivery")) continue;
			tags.add(c);
		}
	// Page titles are noisy ("Checkout | Shop"): only use them as a last resort.
	if (tags.size === 0) for (const c of textTags(pageTitle)) tags.add(c);
	// Every pause is an online checkout, so fast food here is delivery too.
	if (tags.has("fast_food")) tags.add("delivery");
	const ordered = PRIORITY.filter((c) => tags.has(c));
	return { category: ordered[0] ?? "other", tags: ordered };
}

export type PastReflection = {
	category: string;
	site: string;
	decision: "continued" | "left";
	createdAt: Date;
	reason?: string;
};

export type PauseDay = { longDay: boolean; deadlineWithin48h: boolean };

export function dayClause(day: PauseDay | null | undefined): string | null {
	if (!day) return null;
	if (day.longDay && day.deadlineWithin48h)
		return "Long day, and a deadline coming up.";
	if (day.longDay) return "It's been a long day.";
	if (day.deadlineWithin48h) return "You have a deadline coming up.";
	return null;
}

export type PauseInput = {
	site: string;
	itemNames: string[];
	pageTitle?: string;
	goals: Goal[];
	/** Earlier reflections on similar purchases (same category or site), newest first. */
	history: PastReflection[];
	day?: PauseDay;
};

export type GoalMatch = {
	alignment: PauseAlignment;
	goal: Goal | null;
	reason: "limit" | "avoid" | "prefer" | "theme" | "saving" | "none";
};

const tagsOf = (texts: string[]) => {
	const out = new Set<PauseCategory>();
	for (const t of texts) for (const c of textTags(t, true)) out.add(c);
	return out;
};

// What a goal is against (limit/avoid) and toward (prefer).
const goalTags = (g: Goal) => {
	switch (g.type) {
		case "limit":
			return { against: tagsOf([g.subject]), toward: new Set<PauseCategory>() };
		case "swap":
			return { against: tagsOf([g.avoid]), toward: tagsOf([g.prefer]) };
		case "save_toward":
			return {
				against: new Set<PauseCategory>(),
				toward: new Set<PauseCategory>(),
			};
	}
};

const intersects = (a: Set<PauseCategory>, b: PauseCategory[]) =>
	b.some((c) => a.has(c));

/**
 * Match purchase tags against goals. Order: something the user wants to
 * limit or avoid (off_goal) > something they want more of (aligned) >
 * a discretionary buy while saving (off_goal) > neutral.
 */
export function matchGoals(tags: PauseCategory[], goals: Goal[]): GoalMatch {
	for (const g of goals) {
		if (intersects(goalTags(g).against, tags))
			return {
				alignment: "off_goal",
				goal: g,
				reason: g.type === "limit" ? "limit" : "avoid",
			};
	}
	for (const g of goals) {
		if (intersects(goalTags(g).toward, tags))
			return { alignment: "aligned", goal: g, reason: "prefer" };
	}
	// A goal's wider theme ("I want to get fit, so ...") that is not itself
	// the thing being limited or avoided. Savings goals have no theme: buying
	// the thing you save for is not "aligned" spending.
	for (const g of goals) {
		if (g.type === "save_toward") continue;
		const { against } = goalTags(g);
		const theme = [...tagsOf([g.originalWords])].filter((c) => !against.has(c));
		if (theme.length && intersects(new Set(theme), tags))
			return { alignment: "aligned", goal: g, reason: "theme" };
	}
	const saving = goals.find((g) => g.type === "save_toward");
	if (saving && tags.some((c) => DISCRETIONARY.has(c)))
		return { alignment: "off_goal", goal: saving, reason: "saving" };
	return { alignment: "neutral", goal: null, reason: "none" };
}

/** Similar past reflections: same category or same site. */
export function similarHistory(
	history: PastReflection[],
	category: string,
	site: string,
): PastReflection[] {
	const host = normalizeSite(site);
	return history.filter(
		(h) =>
			(category !== "other" && h.category === category) ||
			normalizeSite(h.site) === host,
	);
}

/** A kind one-liner about earlier pauses; never a judgement. */
export function historyLine(
	similar: PastReflection[],
	category: string,
	site: string,
): string | null {
	if (!similar.length) return null;
	const subject =
		category !== "other" && similar[0].category === category
			? categoryLabel(category)
			: normalizeSite(site);
	if (similar.length === 1) {
		return similar[0].decision === "left"
			? `Last time you paused on ${subject}, you chose to leave it.`
			: `Last time you paused on ${subject}, you went ahead, and that was your call.`;
	}
	const left = similar.filter((h) => h.decision === "left").length;
	if (left === 0)
		return `You've paused on ${subject} ${similar.length} times before.`;
	return `You've paused on ${subject} ${similar.length} times before and left it ${left === similar.length ? "each time" : `${left} of them`}.`;
}

const quote = (words: string) => `“${words.trim().replace(/[.!]+$/, "")}”`;

/** The templated question for a match. Calm, open, never shaming. */
export function templateQuestion(
	match: GoalMatch,
	category: PauseCategory,
	hasGoals: boolean,
): string {
	const words = match.goal ? quote(match.goal.originalWords) : null;
	switch (match.reason) {
		case "prefer":
		case "theme":
			return "Nice pick. Will you stick with the habit?";
		case "limit":
		case "avoid":
			return `You wanted ${words}. Do you want this right now?`;
		case "saving":
			return `You're saving toward ${words}. Can this wait, or is it worth it today?`;
		case "none":
			if (!hasGoals)
				return "Quick pause. What is this for, and is it something you really want right now?";
			return category === "other"
				? "Quick pause. What made you want this today?"
				: `Quick pause on ${categoryLabel(category)}. What made you want this today?`;
	}
}

export type RulesResult = {
	category: PauseCategory;
	tags: PauseCategory[];
	alignment: PauseAlignment;
	question: string;
	goalWords: string | null;
	match: GoalMatch;
	similar: PastReflection[];
};

/** The full deterministic answer: category, alignment, question, goal words. */
export function rulesQuestion(input: PauseInput): RulesResult {
	const { category, tags } = inferCategory(
		input.site,
		input.itemNames,
		input.pageTitle,
	);
	const match = matchGoals(tags, input.goals);
	const similar = similarHistory(input.history, category, input.site);
	const line = historyLine(similar, category, input.site);
	const base = templateQuestion(match, category, input.goals.length > 0);
	return {
		category,
		tags,
		alignment: match.alignment,
		question: [line, dayClause(input.day), base].filter(Boolean).join(" "),
		goalWords: match.goal?.originalWords ?? null,
		match,
		similar,
	};
}
