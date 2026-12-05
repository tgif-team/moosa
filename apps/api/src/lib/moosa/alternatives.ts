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

export const placeSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	/** How the place may appear as a merchant name on a bank line. */
	merchantNames: z.array(z.string().min(1)).min(1),
	address: z.string().min(1),
	kind: z.enum(PLACE_KINDS),
	/**
	 * Typical price of `priceItem`; approximate. For clothes it is what one
	 * basic piece costs there, so "cheaper" means below the usual shopping
	 * purchase.
	 */
	price: moneySchema,
	priceItem: z.string().min(1),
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

function toAlternative(place: Place, walk: number, near: boolean): Alternative {
	const amount = formatMoney(Number(place.price.amount), place.price.currency);
	return {
		placeId: place.id,
		name: place.name,
		price: { ...place.price },
		walkMinutes: walk,
		line: near
			? `${place.name} has ${place.priceItem} for about ${amount}, around ${walk} minutes' walk away.`
			: `${place.name} near campus has ${place.priceItem} for about ${amount}, around ${walk} minutes' walk from campus.`,
	};
}

/**
 * Zero to two places, best first: never bought from, then (with a position)
 * asked for by a swap goal and nearest, else cheapest and closest to campus.
 * Returns [] rather than a doubtful option.
 *
 * A place must cost less than the usual purchase. The one exception: a swap
 * goal naming this kind of place, when the user has no money goal at all.
 *
 * With a position, only places within MAX_WALK_MINUTES of it count, of any
 * kind. Without one, only food places count and walking times are from campus.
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
	if (isHoliday(at)) return [];

	const moneyGoal = goals.some((goal) => goal.type !== "swap");
	const known = input.knownMerchants ?? [];

	return (input.places ?? PLACES)
		.map((place) => ({
			place,
			walk: position ? walkFrom(position, place) : place.walkMinutes,
		}))
		.filter(
			(c): c is { place: Place; walk: number } =>
				c.walk !== null &&
				(position
					? c.walk <= MAX_WALK_MINUTES
					: (FOOD_KINDS as readonly string[]).includes(c.place.kind)),
		)
		.filter(
			({ place, walk }) =>
				place.price.currency === usualCost.currency &&
				(place.replaces as string[]).includes(usualCategory) &&
				(Number(place.price.amount) < usual ||
					(!moneyGoal && fitsSwap(place, usualCategory, goals))) &&
				!boughtFrom(place, input.recentMerchants) &&
				minutesUntilClose(place, at) >= walk + BUY_MINUTES,
		)
		.map((c) => ({
			...c,
			seen: Number(boughtFrom(c.place, known)),
			asked: Number(!fitsSwap(c.place, usualCategory, goals)),
		}))
		.sort(
			(a, b) =>
				a.seen - b.seen ||
				(position ? a.asked - b.asked || a.walk - b.walk : 0) ||
				Number(a.place.price.amount) - Number(b.place.price.amount) ||
				a.walk - b.walk ||
				(a.place.id < b.place.id ? -1 : 1),
		)
		.slice(0, 2)
		.map(({ place, walk }) => toAlternative(place, walk, !!position));
}
