// Picks up to two real places near campus to name in a nudge (#72).
// The list in places.json is hand-made, not live data: every row carries its
// sources and the day they were checked. Without a position, "near" means near
// campus. With one (#147), places are ranked by walking distance from it; the
// position is only used for this pick and never stored. Opening hours are
// ordinary ones, so nothing is offered on a Hungarian public holiday or on 24
// and 31 December.
import {
	CATEGORY_PRESETS,
	dateSchema,
	type Goal,
	type Money,
	moneySchema,
} from "@moosa/shared";
import { z } from "zod";
import { formatMoney } from "../money";
import data from "./places.json" with { type: "json" };

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

const FOOD_KINDS = [
	"canteen",
	"bakery",
	"grocery",
	"fast_food",
	"restaurant",
] as const;
const PLACE_KINDS = [...FOOD_KINDS, "clothes"] as const;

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

/**
 * Prices come only from the place's own site or menu (#156). Delivery apps and
 * map listings forbid reusing theirs, so a price is never taken from them.
 */
const priceSourceSchema = z.object({
	url: z.url(),
	type: z.enum(["official", "official_menu"]),
});

/** Cheapest to dearest of one kind of dish on the place's own menu. */
const priceRangeSchema = z
	.object({
		min: z.number().int().positive(),
		max: z.number().int().positive(),
		currency: z.literal("HUF"),
		per: z.enum(["main_dish", "item", "person"]),
		/** What the range covers, as the line says it: "burgers", "mains". */
		label: z.string().min(1),
		source: priceSourceSchema.extend({ checkedOn: dateSchema }),
	})
	.refine((r) => r.min <= r.max, "min must not exceed max");

export const placeSchema = z
	.object({
		id: z.string().min(1),
		name: z.string().min(1),
		/** How the place may appear as a merchant name on a bank line. */
		merchantNames: z.array(z.string().min(1)).min(1),
		address: z.string().min(1),
		kind: z.enum(PLACE_KINDS),
		/**
		 * Typical price of `priceItem`; approximate. For clothes it is what one
		 * basic piece costs there, so "cheaper" means below the usual shopping
		 * purchase. A place may instead have a `priceRange`, or no price at
		 * all: then it is never offered.
		 */
		price: moneySchema.optional(),
		priceItem: z.string().min(1).optional(),
		priceRange: priceRangeSchema.optional(),
		/** Estimated from the address, from Fővám tér. */
		walkMinutes: z.number().int().min(1).max(20),
		/** WGS84, geocoded from the address; not surveyed. */
		lat: z.number().min(-90).max(90).optional(),
		lng: z.number().min(-180).max(180).optional(),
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
		priceSource: priceSourceSchema.optional(),
		hoursSource: sourceSchema,
		checkedOn: dateSchema,
		note: z.string().optional(),
	})
	.refine(
		(p) =>
			(p.price === undefined) === (p.priceItem === undefined) &&
			(p.price === undefined) === (p.priceSource === undefined),
		"price, priceItem and priceSource go together",
	);

export type Place = z.infer<typeof placeSchema>;

export const PLACES: Place[] = z.array(placeSchema).parse(data.places);

/**
 * #272: where a usual purchase happens, by shop. "Nearby" for a nudge means
 * near here, never near the user (P3): no position is read or stored.
 */
export const spotSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	merchantNames: z.array(z.string().min(1)).min(1),
	address: z.string().min(1),
	lat: z.number().min(-90).max(90),
	lng: z.number().min(-180).max(180),
	source: sourceSchema,
	checkedOn: dateSchema,
});

export type Spot = z.infer<typeof spotSchema>;

export const SPOTS: Spot[] = z
	.array(spotSchema)
	.parse((data as { spots?: unknown[] }).spots ?? []);

/** The spot of a shop, matched like a bank line's merchant name. */
export function spotFor(shop: string, spots: Spot[] = SPOTS): Spot | null {
	return (
		spots.find((s) => s.merchantNames.some((n) => isSameMerchant(shop, n))) ??
		null
	);
}

export type Alternative = {
	placeId: string;
	name: string;
	/** The most it costs: the exact item price, or the top of the menu range. */
	price: Money;
	walkMinutes: number;
	line: string;
};

export type Position = { lat: number; lng: number };

export type PickInput = {
	at: Date;
	/**
	 * Where the user is now, when the phone sent it. Absent: the campus list
	 * with its campus walking estimates, as before #147.
	 */
	position?: Position | null;
	usualCategory: string | null;
	usualCost: Money | null;
	placeType: "campus" | "home" | "gym" | "other" | null;
	goals: Goal[];
	/** Merchants bought from in the last 7 days: never offered. */
	recentMerchants: string[];
	/** Older purchase history: offered only after places never bought from. */
	knownMerchants?: string[];
	places?: Place[];
	/**
	 * Only these kinds count, ranked by a swap goal asking for them before
	 * price. Absent: food without a position, any kind with one.
	 */
	kinds?: readonly Place["kind"][];
	/**
	 * A suggestion for another day (after a Pause on a webshop): the place need
	 * not be open now, and the line says "if you still need something".
	 */
	later?: boolean;
};

/** Walking speed, and how much longer streets are than a straight line. */
const METRES_PER_MINUTE = 80;
const STREET_FACTOR = 1.3;
/** Farther than this from the user, a place is not offered. */
export const MAX_WALK_MINUTES = 12;

/** Straight-line distance in metres (haversine). */
export function distanceMetres(a: Position, b: Position): number {
	const rad = Math.PI / 180;
	const dLat = (b.lat - a.lat) * rad;
	const dLng = (b.lng - a.lng) * rad;
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
	return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Walking minutes from a position, or null when the place has no coordinates. */
export function walkFrom(position: Position, place: Place): number | null {
	if (place.lat === undefined || place.lng === undefined) return null;
	const metres = distanceMetres(position, { lat: place.lat, lng: place.lng });
	return Math.max(1, Math.ceil((metres * STREET_FACTOR) / METRES_PER_MINUTE));
}

/** Minutes needed at the counter on top of the walk, before closing. */
const BUY_MINUTES = 5;
/** Fixed public holidays, plus 24 and 31 December (short opening). */
const HOLIDAYS = [
	"01-01",
	"03-15",
	"05-01",
	"08-20",
	"10-23",
	"11-01",
	"12-24",
	"12-25",
	"12-26",
	"12-31",
];
/** Good Friday, Easter and Whit Sunday and Monday, in days from Easter. */
const EASTER_OFFSETS = [-2, 0, 1, 49, 50];

const budapest = new Intl.DateTimeFormat("en-US", {
	timeZone: "Europe/Budapest",
	weekday: "short",
	year: "numeric",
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
		year: Number(parts.year),
		monthDay: `${parts.month}-${parts.day}`,
		minute: Number(parts.hour) * 60 + Number(parts.minute),
	};
}

/** Easter Sunday as a UTC timestamp (Gregorian computus). */
function easter(year: number): number {
	const a = year % 19;
	const b = Math.floor(year / 100);
	const c = year % 100;
	const h =
		(19 * a + b - Math.floor(b / 4) - Math.floor((8 * b + 13) / 25) + 15) % 30;
	const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
	const m = Math.floor((a + 11 * h + 22 * l) / 451);
	const n = h + l - 7 * m + 114;
	return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

function isHoliday(at: Date): boolean {
	const { year, monthDay } = localTime(at);
	const [month, day] = monthDay.split("-").map(Number);
	const fromEaster = Math.round(
		(Date.UTC(year, month - 1, day) - easter(year)) / 86_400_000,
	);
	return HOLIDAYS.includes(monthDay) || EASTER_OFFSETS.includes(fromEaster);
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

/** Words banks glue onto a brand: "TESCOEXPRESSZBUDAPEST". */
const GLUED =
	/^(.{3,}?)(expressz|express|budapest|etterem|restaurant|abc|kft)$/;

function unglue(token: string): string[] {
	const match = GLUED.exec(token);
	return match ? [...unglue(match[1]), match[2]] : [token];
}

function words(name: string): string[] {
	return (
		name
			.normalize("NFD")
			.replace(/[\u0300-\u036f'’`]/g, "")
			.toLowerCase()
			// Letters and digits apart: "TESCO41234".
			.match(/[a-z]+|[0-9]+/g)
			?.flatMap(unglue) ?? []
	);
}

/**
 * True when a merchant name on a bank line is this place. Compares whole words,
 * so "MCDONALDS 118 KALVIN" is McDonald's and not another place on Kálvin tér.
 * A longer name may also be cut off ("THE BURGER PROJ"), as long as two thirds
 * of it and part of its second word are there.
 */
export function isSameMerchant(merchant: string, alias: string): boolean {
	const aliasWords = words(alias);
	const target = aliasWords.join("");
	if (!target) return false;
	const shortest = Math.max(
		Math.ceil((target.length * 2) / 3),
		aliasWords[0].length + 3,
	);
	const tokens = words(merchant);
	return tokens.some((_, start) => {
		let joined = "";
		for (let end = start; end < tokens.length; end++) {
			joined += tokens[end];
			if (joined === target) return true;
			if (joined.length >= shortest && target.startsWith(joined)) return true;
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
	clothes: /cloth|second[- ]hand|thrift|használt|ruha/i,
};

const NEGATION =
	/\b(not|no|never|without|instead of|rather than|other than|except|anything but|avoid|less|fewer|skip|stop|nem)\b|n[’']t\b/i;

/**
 * True when the text asks for the thing. A mention after a negation in the same
 * clause does not count: "cooking at home, not a restaurant".
 */
function wants(text: string, word: RegExp): boolean {
	return text.split(/[,;.:!?()]/).some((clause) => {
		const match = word.exec(clause);
		if (!match) return false;
		// Hungarian puts "helyett" (instead of) after the word.
		return (
			!NEGATION.test(clause.slice(0, match.index)) && !/helyett/i.test(clause)
		);
	});
}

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
				wants(goal.prefer, wanted),
		)
	);
}

/**
 * The most the place costs, in the usual purchase's currency: its exact item
 * price, else the top of its menu range. Null when no price is known.
 */
export function topPrice(place: Place, currency: string): number | null {
	if (place.price)
		return place.price.currency === currency
			? Number(place.price.amount)
			: null;
	if (place.priceRange)
		return place.priceRange.currency === currency ? place.priceRange.max : null;
	return null;
}

/**
 * Cheaper only when it surely is: the exact item price is below the usual
 * purchase, or the whole menu range is at or below it.
 */
function isCheaper(place: Place, top: number, usual: number): boolean {
	return place.price ? top < usual : top <= usual;
}

/** "a single burger for about 1 990 Ft" or "burgers at 2 990–5 490 Ft on its menu". */
function priceWords(place: Place): string {
	if (place.price && place.priceItem)
		return `${place.priceItem} for about ${formatMoney(Number(place.price.amount), place.price.currency)}`;
	const range = place.priceRange;
	if (!range) throw new Error(`no price for ${place.id}`);
	const max = formatMoney(range.max, range.currency);
	const span =
		range.min === range.max
			? max
			: `${formatMoney(range.min, range.currency).replace(/ Ft$/, "")}–${max}`;
	return `${range.label} at ${span} on its menu`;
}

function toAlternative(
	place: Place,
	top: number,
	currency: string,
	walk: number,
	near: boolean,
	later: boolean,
): Alternative {
	const price = priceWords(place);
	const line = near
		? `${place.name} has ${price}, around ${walk} minutes' walk away.`
		: `${place.name} near campus has ${price}, around ${walk} minutes' walk from campus.`;
	return {
		placeId: place.id,
		name: place.name,
		price: { amount: String(top), currency },
		walkMinutes: walk,
		line: later ? `If you still need something, ${line}` : line,
	};
}

/**
 * Zero to two places, best first: never bought from, then (with a position)
 * asked for by a swap goal and nearest, else cheapest and closest to campus.
 * Returns [] rather than a doubtful option.
 *
 * A place must cost less than the usual purchase: its exact item price below
 * it, or its whole menu range at or below it. A place with no known price is
 * never offered. The one exception to "cheaper": a swap goal naming this kind
 * of place, when the user has no money goal at all.
 *
 * With a position, only places within MAX_WALK_MINUTES of it count, of any
 * kind. Without one, only food places count and walking times are from campus.
 * `kinds` narrows either list; `later` drops the "open now" rule.
 */
export function pickAlternatives(input: PickInput): Alternative[] {
	const { at, usualCategory, usualCost, placeType, goals } = input;
	const position = input.position ?? null;
	// Without a position the list only covers campus. "other" is allowed: it
	// is a place with no label, such as a purchase on the way, and the line
	// says "near campus".
	if (!position && (placeType === "home" || placeType === "gym")) return [];
	if (!usualCategory || !usualCost) return [];
	const usual = Number(usualCost.amount);
	if (!(usual > 0)) return [];
	// A suggestion for another day does not depend on today being a holiday.
	if (!input.later && isHoliday(at)) return [];

	const moneyGoal = goals.some((goal) => goal.type !== "swap");
	const known = input.knownMerchants ?? [];
	const kinds: readonly string[] | null =
		input.kinds ?? (position ? null : FOOD_KINDS);
	const later = !!input.later;

	return (input.places ?? PLACES)
		.map((place) => ({
			place,
			walk: position ? walkFrom(position, place) : place.walkMinutes,
			top: topPrice(place, usualCost.currency),
		}))
		.filter(
			(c): c is { place: Place; walk: number; top: number } =>
				c.walk !== null &&
				// No known price: never offered, not even for a swap goal.
				c.top !== null &&
				(!position || c.walk <= MAX_WALK_MINUTES) &&
				(!kinds || kinds.includes(c.place.kind)),
		)
		.filter(
			({ place, walk, top }) =>
				(place.replaces as string[]).includes(usualCategory) &&
				(isCheaper(place, top, usual) ||
					(!moneyGoal && fitsSwap(place, usualCategory, goals))) &&
				!boughtFrom(place, input.recentMerchants) &&
				(later || minutesUntilClose(place, at) >= walk + BUY_MINUTES),
		)
		.map((c) => ({
			...c,
			seen: Number(boughtFrom(c.place, known)),
			asked: Number(!fitsSwap(c.place, usualCategory, goals)),
		}))
		.sort(
			(a, b) =>
				a.seen - b.seen ||
				(position || input.kinds ? a.asked - b.asked : 0) ||
				(position ? a.walk - b.walk : 0) ||
				a.top - b.top ||
				a.walk - b.walk ||
				(a.place.id < b.place.id ? -1 : 1),
		)
		.slice(0, 2)
		.map(({ place, walk, top }) =>
			toAlternative(place, top, usualCost.currency, walk, !!position, later),
		);
}
