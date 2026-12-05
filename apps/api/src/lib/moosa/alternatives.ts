// Picks up to two real places near campus to name in a nudge (#72).
// The list in places.json is hand-made, not live data: every row carries its
// sources and the day they were checked. "Near" means near campus, never near
// the user's phone. Public holidays are only guarded around Christmas and New
// Year, where nothing is offered.
import {
	CATEGORY_PRESETS,
	dateSchema,
	type Goal,
	type Money,
	moneySchema,
} from "@moosa/shared";
import { z } from "zod";
import data from "./places.json" with { type: "json" };

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

const openingSchema = z.object({
	open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
	// A close at or before the opening time means after midnight.
	close: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/),
});
// null means closed that day.
const daySchema = openingSchema.nullable();

const sourceSchema = z.object({
	url: z.url(),
	type: z.enum(["official", "delivery_listing", "third_party"]),
});

export const placeSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	/** How the place may appear as a merchant name on a bank line. */
	merchantNames: z.array(z.string().min(1)).min(1),
	address: z.string().min(1),
	kind: z.enum(["canteen", "bakery", "grocery", "fast_food", "restaurant"]),
	/** Typical price of `priceItem`; approximate. */
	price: moneySchema,
	priceItem: z.string().min(1),
	/** Estimated from the address, from Fővám tér. */
	walkMinutes: z.number().int().min(1).max(12),
	hours: z.object({
		mon: daySchema,
		tue: daySchema,
		wed: daySchema,
		thu: daySchema,
		fri: daySchema,
		sat: daySchema,
		sun: daySchema,
	}),
	replaces: z.array(z.enum(CATEGORY_PRESETS)).min(1),
	goalTypes: z.array(z.enum(["limit", "swap", "save_toward"])).min(1),
	priceSource: sourceSchema,
	hoursSource: sourceSchema,
	checkedOn: dateSchema,
	note: z.string().optional(),
});

export type Place = z.infer<typeof placeSchema>;

export const PLACES: Place[] = z.array(placeSchema).parse(data.places);

export type Alternative = {
	placeId: string;
	name: string;
	price: Money;
	walkMinutes: number;
	line: string;
};

export type PickInput = {
	at: Date;
	usualCategory: string | null;
	usualCost: Money | null;
	placeType: "campus" | "home" | "gym" | "other" | null;
	goals: Goal[];
	/** Merchants bought from in the last 7 days: never offered. */
	recentMerchants: string[];
	/** Older purchase history: offered only after places never bought from. */
	knownMerchants?: string[];
	places?: Place[];
};

/** Minutes needed at the counter on top of the walk, before closing. */
const BUY_MINUTES = 5;
/** Month-day pairs when ordinary opening hours cannot be trusted. */
const HOLIDAYS = ["12-24", "12-25", "12-26", "12-31", "01-01"];

const budapest = new Intl.DateTimeFormat("en-US", {
	timeZone: "Europe/Budapest",
	weekday: "short",
	month: "2-digit",
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

function localTime(at: Date) {
	const parts = Object.fromEntries(
		budapest.formatToParts(at).map((p) => [p.type, p.value]),
	);
	return {
		day: DAYS.indexOf(parts.weekday.toLowerCase() as (typeof DAYS)[number]),
		monthDay: `${parts.month}-${parts.day}`,
		minute: Number(parts.hour) * 60 + Number(parts.minute),
	};
}

function minutes(time: string): number {
	const [h, m] = time.split(":").map(Number);
	return h * 60 + m;
}

/** Opening span of one weekday in minutes from its midnight. */
function span(place: Place, day: number) {
	const hours = place.hours[DAYS[(day + 7) % 7]];
	if (!hours) return null;
	const from = minutes(hours.open);
	const to = minutes(hours.close);
	return { from, to: to > from ? to : to + 1440 };
}

/** Minutes left until the place closes; 0 when it is closed at `at`. */
export function minutesUntilClose(place: Place, at: Date): number {
	const { day, minute } = localTime(at);
	// Yesterday's opening may run past midnight.
	for (const offset of [-1, 0]) {
		const today = span(place, day + offset);
		if (!today) continue;
		const now = minute - offset * 1440;
		if (now < today.from || now >= today.to) continue;
		const next = span(place, day + offset + 1);
		// Open through midnight into the next day: no closing in between.
		const joined = today.to === 1440 && next?.from === 0 ? next.to : 0;
		return today.to + joined - now;
	}
	return 0;
}

function words(name: string): string[] {
	return name
		.normalize("NFD")
		.replace(/[̀-ͯ'’`]/g, "")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
}

/**
 * True when a merchant name on a bank line is this place. Compares whole words,
 * so "MCDONALDS 118 KALVIN" is McDonald's and not another place on Kálvin tér.
 */
export function isSameMerchant(merchant: string, alias: string): boolean {
	const target = words(alias).join("");
	if (!target) return false;
	const tokens = words(merchant);
	return tokens.some((_, start) => {
		let joined = "";
		for (let end = start; end < tokens.length; end++) {
			joined += tokens[end];
			if (joined === target) return true;
		}
		return false;
	});
}

function boughtFrom(place: Place, merchants: string[]): boolean {
	return merchants.some((merchant) =>
		[place.name, ...place.merchantNames].some((alias) =>
			isSameMerchant(merchant, alias),
		),
	);
}

const KIND_WORDS: Record<Place["kind"], RegExp | null> = {
	canteen: /canteen|menza/i,
	bakery: /bakery|bagel|pék/i,
	grocery: /grocer|supermarket/i,
	restaurant: /restaurant|sit[- ]down/i,
	fast_food: null,
};

/** A swap goal that asks for this kind of place instead of the usual one. */
function fitsSwap(place: Place, category: string, goals: Goal[]): boolean {
	const usual = new RegExp(category.replace("_", "[ _-]?"), "i");
	const wanted = KIND_WORDS[place.kind];
	return (
		wanted !== null &&
		place.goalTypes.includes("swap") &&
		goals.some(
			(goal) =>
				goal.type === "swap" &&
				usual.test(goal.avoid) &&
				wanted.test(goal.prefer),
		)
	);
}

function toAlternative(place: Place): Alternative {
	const amount = Number(place.price.amount).toLocaleString("en-US");
	return {
		placeId: place.id,
		name: place.name,
		price: { ...place.price },
		walkMinutes: place.walkMinutes,
		line: `${place.name} near campus has ${place.priceItem} for about ${amount} Ft, around ${place.walkMinutes} minutes' walk.`,
	};
}

/**
 * Zero to two places, best first: never bought from, then cheapest, then
 * closest. Returns [] rather than a doubtful option.
 *
 * A place must cost less than the usual purchase. The one exception: a swap
 * goal naming this kind of place, when the user has no money goal at all.
 */
export function pickAlternatives(input: PickInput): Alternative[] {
	const { at, usualCategory, usualCost, placeType, goals } = input;
	// The list only covers campus. "other" is allowed: it is a place with no
	// label, such as a purchase on the way, and the line says "near campus".
	if (placeType === "home" || placeType === "gym") return [];
	if (!usualCategory || !usualCost) return [];
	const usual = Number(usualCost.amount);
	if (!(usual > 0)) return [];
	if (HOLIDAYS.includes(localTime(at).monthDay)) return [];

	const moneyGoal = goals.some((goal) => goal.type !== "swap");
	const known = input.knownMerchants ?? [];

	return (input.places ?? PLACES)
		.filter(
			(place) =>
				place.price.currency === usualCost.currency &&
				(place.replaces as string[]).includes(usualCategory) &&
				(Number(place.price.amount) < usual ||
					(!moneyGoal && fitsSwap(place, usualCategory, goals))) &&
				!boughtFrom(place, input.recentMerchants) &&
				minutesUntilClose(place, at) >= place.walkMinutes + BUY_MINUTES,
		)
		.map((place) => ({ place, seen: Number(boughtFrom(place, known)) }))
		.sort(
			(a, b) =>
				a.seen - b.seen ||
				Number(a.place.price.amount) - Number(b.place.price.amount) ||
				a.place.walkMinutes - b.place.walkMinutes ||
				(a.place.id < b.place.id ? -1 : 1),
		)
		.slice(0, 2)
		.map(({ place }) => toAlternative(place));
}
