/**
 * What a trip could cost (#269, D2): rules only, the model never writes a
 * number. The user's own history comes first (food is their usual day ×
 * 1.5; a line past trips kept running over or under is scaled by it), then
 * a small table of Hungarian defaults per kind of trip. The kind comes from
 * the title's words; only when they miss may the model pick one (`kind.ts`).
 */

import type {
	TripActual,
	TripKind,
	TripLine,
	TripLineKey,
} from "@moosa/shared";
import { formatMoney } from "../money";

/** Words in a title that say the kind, accents stripped, lower case. */
const KIND_WORDS: [TripKind, RegExp][] = [
	[
		"ski",
		/\b(ski\w*|siel\w*|sielni|snowboard\w*|jasna|chopok|kaprun|schladming|zillertal|bansko|zakopane|bukovina|matraszentistvan|kekes|lift)\b/,
	],
	[
		"festival",
		/\b(festival\w*|fesztival\w*|sziget|volt|balaton sound|efott|campus|fishing on orfu|strand fesztival|koncert\w*|concert\w*)\b/,
	],
	[
		"beach",
		/\b(balaton\w*|beach|strand\w*|tenger\w*|sea|horvat\w*|croatia|split|zadar|siofok|tihany|fured|keszthely|tisza\w*|velence)\b/,
	],
	[
		"city",
		/\b(city|varos\w*|vienna|becs|wien|prague|praga|berlin|paris|london|rome|roma|barcelona|krakow|krakko|amsterdam|milan\w*|munich|munchen|bratislava|pozsony|ljubljana|zagreb|trip to)\b/,
	],
];

/** Accents out, lower case: "Síelés Jasnában" → "sieles jasnaban". */
export const fold = (s: string) =>
	s
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();

/** The kind from the title's words; null when no word says it. */
export function kindFromWords(title: string): TripKind | null {
	const words = fold(title);
	for (const [kind, re] of KIND_WORDS) if (re.test(words)) return kind;
	return null;
}

/** Whole HUF; other currencies are divided by these (about, Dec 2026). */
const HUF_PER: Record<string, number> = {
	HUF: 1,
	EUR: 400,
	USD: 370,
	GBP: 470,
};

type Fixed = {
	key: TripLineKey;
	label: string;
	huf: number;
	per: "trip" | "night" | "day" | "fullDay";
	basis: string;
};

/** Defaults per kind, per person, in HUF. Food is worked out from history. */
export const DEFAULTS: Record<TripKind, Fixed[]> = {
	ski: [
		{
			key: "travel",
			label: "Travel",
			huf: 16_000,
			per: "trip",
			basis: "Train or fuel, there and back",
		},
		{ key: "stay", label: "Stay", huf: 16_000, per: "night", basis: "" },
		{ key: "pass", label: "Lift pass", huf: 18_000, per: "fullDay", basis: "" },
	],
	city: [
		{
			key: "travel",
			label: "Travel",
			huf: 20_000,
			per: "trip",
			basis: "Train, bus or flight, there and back",
		},
		{ key: "stay", label: "Stay", huf: 15_000, per: "night", basis: "" },
		{
			key: "extras",
			label: "Sights and going out",
			huf: 6_000,
			per: "day",
			basis: "",
		},
	],
	beach: [
		{
			key: "travel",
			label: "Travel",
			huf: 9_000,
			per: "trip",
			basis: "Train or fuel, there and back",
		},
		{ key: "stay", label: "Stay", huf: 14_000, per: "night", basis: "" },
		{
			key: "extras",
			label: "Beach and extras",
			huf: 4_000,
			per: "day",
			basis: "",
		},
	],
	festival: [
		{
			key: "travel",
			label: "Travel",
			huf: 8_000,
			per: "trip",
			basis: "There and back",
		},
		{
			key: "ticket",
			label: "Ticket",
			huf: 35_000,
			per: "trip",
			basis: "A usual pass",
		},
		{
			key: "extras",
			label: "Drinks and extras",
			huf: 5_000,
			per: "day",
			basis: "",
		},
	],
	other: [
		{
			key: "travel",
			label: "Travel",
			huf: 10_000,
			per: "trip",
			basis: "There and back",
		},
		{ key: "stay", label: "Stay", huf: 14_000, per: "night", basis: "" },
		{ key: "extras", label: "Extras", huf: 4_000, per: "day", basis: "" },
	],
};

/** Food per day with no history yet, in HUF. */
export const FOOD_DEFAULT_HUF = 7_000;
/** Away, a day's food costs about this much more than a usual day. */
export const FOOD_FACTOR = 1.5;
/** A past ratio counts only inside these bounds (one odd trip can't run away). */
const RATIO_MIN = 0.7;
const RATIO_MAX = 1.5;

/** Rounded to 500 Ft (or 1 unit elsewhere): a forecast is never exact. */
export function roundLine(value: number, currency: string): number {
	const step = currency === "HUF" ? 500 : 1;
	return Math.max(0, Math.round(value / step) * step);
}

const fromHuf = (huf: number, currency: string) =>
	huf / (HUF_PER[currency] ?? 1);

/** Days and nights of a trip from its dates (both days count). */
export function spanOf(
	from: string,
	to: string,
): { days: number; nights: number } {
	const nights = Math.round(
		(Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
			86_400_000,
	);
	return { days: nights + 1, nights };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * How far past trips' actuals ran from their forecast, per line: the sum of
 * actuals over the sum of forecasts, kept inside 0.7–1.5. Lines the user
 * set themselves are left out: they were a choice, not a guess.
 */
export function ratiosFrom(
	past: { lines: TripLine[]; actual: TripActual[] }[],
): Partial<Record<TripLineKey, number>> {
	const sums = new Map<TripLineKey, { f: number; a: number }>();
	for (const t of past)
		for (const a of t.actual) {
			const line = t.lines.find((l) => l.key === a.key);
			if (!line || line.edited || a.forecast <= 0) continue;
			const s = sums.get(a.key) ?? { f: 0, a: 0 };
			s.f += a.forecast;
			s.a += a.actual;
			sums.set(a.key, s);
		}
	const out: Partial<Record<TripLineKey, number>> = {};
	for (const [key, s] of sums) {
		const r = s.a / s.f;
		if (Math.abs(r - 1) < 0.05) continue;
		out[key] = Math.min(RATIO_MAX, Math.max(RATIO_MIN, r));
	}
	return out;
}

/** The forecast lines for a new trip. */
export function forecastLines(input: {
	kind: TripKind;
	from: string;
	to: string;
	currency: string;
	/** The user's usual day's spending, whole units; null with no history. */
	usualDay: number | null;
	ratios?: Partial<Record<TripLineKey, number>>;
}): TripLine[] {
	const { kind, currency } = input;
	const { days, nights } = spanOf(input.from, input.to);
	const money = (n: number) => formatMoney(n, currency);
	const ratios = input.ratios ?? {};
	// A past ratio scales the unit, so "2 days × 18 000 Ft" always adds up.
	const scaled = (key: TripLineKey, unit: number) => {
		const r = ratios[key];
		return {
			unit: roundLine(unit * (r ?? 1), currency),
			note: r ? `, ${r > 1 ? "raised" : "lowered"} from your last trips` : "",
		};
	};
	const lines: TripLine[] = [];
	for (const d of DEFAULTS[kind]) {
		const count =
			d.per === "trip"
				? 1
				: d.per === "night"
					? nights
					: d.per === "day"
						? days
						: Math.max(1, days - 1);
		if (count === 0) continue;
		const { unit, note } = scaled(d.key, fromHuf(d.huf, currency));
		const basis =
			d.per === "trip"
				? d.basis
				: `${plural(count, d.per === "night" ? "night" : "day")} × ${money(unit)}`;
		lines.push({
			key: d.key,
			label: d.label,
			amount: unit * count,
			basis: `${basis}${note}`,
			edited: false,
		});
	}
	const usual = input.usualDay && input.usualDay > 0 ? input.usualDay : null;
	const food = scaled(
		"food",
		usual ? usual * FOOD_FACTOR : fromHuf(FOOD_DEFAULT_HUF, currency),
	);
	// Food sits after travel, stay and a ticket, before the pass and extras.
	const at = lines.findIndex((l) => l.key === "pass" || l.key === "extras");
	lines.splice(at === -1 ? lines.length : at, 0, {
		key: "food",
		label: "Food",
		amount: food.unit * days,
		basis: `${plural(days, "day")} × ${money(food.unit)}${usual ? ", your usual day × 1.5" : ""}${food.note}`,
		edited: false,
	});
	return lines;
}

export const forecastTotal = (lines: readonly TripLine[]) =>
	lines.reduce((s, l) => s + l.amount, 0);

const FOOD_CATEGORIES = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"coffee",
	"bars",
	"canteen",
]);
const STAY_WORDS =
	/\b(hotel\w*|szallo\w*|szallas\w*|apartman\w*|apartment|booking|airbnb|hostel|panzio|vendeghaz|chalet|pension|haz|house|cottage)\b/;
const PASS_WORDS =
	/\b(lift|skipass|ski pass|sipalya|bergbahn\w*|gondola|lanovk\w*|jasna|chopok|ski)\b/;
const TICKET_WORDS =
	/\b(jegy|ticket\w*|festival\w*|fesztival\w*|sziget|volt)\b/;

/** Which forecast line a purchase falls under, among the trip's lines. */
export function lineFor(
	p: { title: string; category: string | null },
	keys: readonly TripLineKey[],
): TripLineKey {
	const words = fold(p.title);
	const has = (k: TripLineKey) => keys.includes(k);
	if (has("stay") && STAY_WORDS.test(words)) return "stay";
	if (has("pass") && PASS_WORDS.test(words)) return "pass";
	if (has("ticket") && TICKET_WORDS.test(words)) return "ticket";
	if (has("travel") && p.category === "transport") return "travel";
	if (has("food") && p.category && FOOD_CATEGORIES.has(p.category))
		return "food";
	if (has("extras")) return "extras";
	if (has("pass")) return "pass";
	return keys[keys.length - 1] ?? "extras";
}

/** Forecast against actual for each line, in the forecast's order. */
export function actualsOf(
	lines: readonly TripLine[],
	purchases: readonly { amount: number; line: TripLineKey }[],
): TripActual[] {
	return lines.map((l) => ({
		key: l.key,
		label: l.label,
		forecast: l.amount,
		actual: purchases
			.filter((p) => p.line === l.key)
			.reduce((s, p) => s + p.amount, 0),
	}));
}

/**
 * After the trip, one line on what Moosa takes into the next one: the line
 * furthest off, when it is off by at least 15% and a real sum.
 */
export function learnedLine(
	actual: readonly TripActual[],
	currency: string,
): string | null {
	const minGap = currency === "HUF" ? 2_000 : 5;
	let worst: TripActual | null = null;
	for (const a of actual) {
		const gap = Math.abs(a.actual - a.forecast);
		if (gap < minGap || a.forecast <= 0 || gap / a.forecast < 0.15) continue;
		if (!worst || gap > Math.abs(worst.actual - worst.forecast)) worst = a;
	}
	if (!worst) {
		const total = actual.reduce((s, a) => s + a.actual, 0);
		return total > 0
			? "Close to the forecast. Moosa keeps it for next time."
			: null;
	}
	const gap = formatMoney(Math.abs(worst.actual - worst.forecast), currency);
	return worst.actual > worst.forecast
		? `${worst.label} ran ${gap} over. Moosa plans for it next trip.`
		: `${worst.label} came in ${gap} under. Moosa plans for it next trip.`;
}
