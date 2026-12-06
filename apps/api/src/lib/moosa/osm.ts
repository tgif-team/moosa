/**
 * Real places around a usual spot, from OpenStreetMap (#272), for the place
 * card's "Also nearby". No prices: OSM rarely has them, and a price Moosa
 * shows must come from the place itself (#156), so these are never put in a
 * notification.
 *
 * Usage: the Overpass instance's fair use (dev.overpass-api.de/overpass-doc,
 * "commons"): one query per spot, cached for a day in memory, an identifying
 * User-Agent, a short timeout. The point asked about is a shop's address from
 * places.json, never the user's position. When the query fails, the saved
 * snapshot (osm-snapshot.json, same licence) is used, so the demo never
 * depends on it. Data © OpenStreetMap contributors, ODbL.
 */

import { z } from "zod";
import { askOrNull } from "../llm-seam";
import { distanceMetres, type Position } from "./alternatives";
import snapshot from "./osm-snapshot.json" with { type: "json" };

export const OSM_ATTRIBUTION = "Places nearby: © OpenStreetMap contributors";
/** Tried in order; both are public instances listed on the OSM wiki. */
export const OVERPASS_URLS = process.env.OVERPASS_URL
	? [process.env.OVERPASS_URL]
	: [
			"https://overpass.private.coffee/api/interpreter",
			"https://maps.mail.ru/osm/tools/overpass/api/interpreter",
		];
const USER_AGENT = "Moosa/0.1 (hackathon app; nudges near a shop)";
const RADIUS_M = 700;
const TIMEOUT_MS = 4000;
const CACHE_MS = 24 * 3_600_000;
const METRES_PER_MINUTE = 80;
const STREET_FACTOR = 1.3;

export type OsmPlace = {
	id: string;
	name: string;
	/** amenity or shop value: "restaurant", "bakery", ... */
	kind: string;
	cuisine: string[];
	vegetarian: boolean;
	lat: number;
	lng: number;
};

type Element = {
	type: string;
	id: number;
	lat?: number;
	lon?: number;
	center?: { lat: number; lon: number };
	tags?: Record<string, string>;
};

export function overpassQuery(at: Position, radius = RADIUS_M): string {
	const around = `around:${radius},${at.lat},${at.lng}`;
	return `[out:json][timeout:10];(nwr[amenity~"^(restaurant|fast_food|cafe)$"][name](${around});nwr[shop~"^(bakery|supermarket|convenience|deli)$"][name](${around}););out center tags 80;`;
}

export function parseElements(elements: Element[]): OsmPlace[] {
	return elements.flatMap((e) => {
		const tags = e.tags ?? {};
		const lat = e.lat ?? e.center?.lat;
		const lng = e.lon ?? e.center?.lon;
		const name = tags.name?.trim();
		const kind = tags.amenity ?? tags.shop;
		if (!name || !kind || lat === undefined || lng === undefined) return [];
		return [
			{
				id: `${e.type}/${e.id}`,
				name,
				kind,
				cuisine: (tags.cuisine ?? "")
					.split(";")
					.map((c) => c.trim().toLowerCase())
					.filter(Boolean),
				vegetarian:
					["yes", "only"].includes(tags["diet:vegetarian"] ?? "") ||
					["yes", "only"].includes(tags["diet:vegan"] ?? ""),
				lat,
				lng,
			},
		];
	});
}

const cache = new Map<string, { at: number; places: OsmPlace[] }>();

export type Fetcher = typeof fetch;

/** Places around `at`; the snapshot when Overpass is slow or down. Never throws. */
export async function placesAround(
	key: string,
	at: Position,
	deps: { fetch?: Fetcher; now?: number } = {},
): Promise<OsmPlace[]> {
	const now = deps.now ?? Date.now();
	const hit = cache.get(key);
	if (hit && now - hit.at < CACHE_MS) return hit.places;
	const saved = (snapshot as unknown as { spots: Record<string, Element[]> })
		.spots[key];
	const live = fetchLive(key, at, now, deps.fetch ?? fetch);
	// A saved spot answers at once (the card never waits on a busy public
	// server); the live answer refreshes the cache for next time.
	if (saved) {
		void live;
		return parseElements(saved);
	}
	return (await live) ?? [];
}

async function fetchLive(
	key: string,
	at: Position,
	now: number,
	fetcher: Fetcher,
): Promise<OsmPlace[] | null> {
	for (const url of OVERPASS_URLS) {
		try {
			const res = await fetcher(url, {
				method: "POST",
				headers: {
					"User-Agent": USER_AGENT,
					"Content-Type": "application/x-www-form-urlencoded",
				},
				body: `data=${encodeURIComponent(overpassQuery(at))}`,
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
			if (!res.ok) continue;
			const json = (await res.json()) as { elements?: Element[] };
			const places = parseElements(json.elements ?? []);
			if (!places.length) continue;
			cache.set(key, { at: now, places });
			return places;
		} catch {
			// An instance down or slow: try the next one.
		}
	}
	return null;
}

export const walkMinutes = (from: Position, to: Position) =>
	Math.max(
		1,
		Math.ceil((distanceMetres(from, to) * STREET_FACTOR) / METRES_PER_MINUTE),
	);

const LIGHT = new Set([
	"salad",
	"soup",
	"vegetarian",
	"vegan",
	"healthy",
	"poke",
	"juice",
	"sandwich",
	"bagel",
]);
const HEAVY = new Set([
	"burger",
	"chicken",
	"fried_chicken",
	"pizza",
	"kebab",
	"donut",
]);

/**
 * The rule's goal-fit line, or null when the place does not fit. Also the
 * demo fallback whenever the model gives nothing.
 */
export function ruleFit(p: OsmPlace): string | null {
	if (p.cuisine.some((c) => HEAVY.has(c))) return null;
	if (p.kind === "supermarket" || p.kind === "convenience")
		return "Sandwiches and ready meals, the cheapest quick bite";
	if (p.kind === "bakery")
		return "A filled pastry or a sandwich, quick and cheap";
	if (p.vegetarian || p.cuisine.some((c) => LIGHT.has(c)))
		return p.cuisine.includes("soup")
			? "Soup: quick, filling, cheaper than a menu"
			: "Lighter plates, a proper sit-down meal";
	return null;
}

const FIT_TASK = [
	"For each nearby food place, say whether it fits the user's goal better than a quick fast-food meal, judging only from its OpenStreetMap tags (kind, cuisine, vegetarian) and the goal words.",
	"fit: true only if it is plausibly cheaper or a more proper meal than fast food. line: at most 60 characters, English, no prices or numbers, no comments on health, calories, weight or bodies.",
].join("\n");

const fitCache = new Map<string, string | null>();

/**
 * Up to `max` places that fit, nearest first, each with a one-line why. The
 * model judges fit when it answers (cached per place and goal); otherwise the
 * rule does.
 */
export async function fittingNearby(
	places: OsmPlace[],
	from: Position,
	opts: {
		goalWords: string | null;
		exclude: string[];
		max?: number;
		ask?: typeof askOrNull;
	},
): Promise<{ name: string; kind: string; walkMinutes: number; fit: string }[]> {
	const skip = opts.exclude.map((n) => n.toLowerCase());
	const near = places
		.filter(
			(p) =>
				!skip.some(
					(s) =>
						p.name.toLowerCase().includes(s) ||
						s.includes(p.name.toLowerCase()),
				),
		)
		.map((p) => ({ p, walk: walkMinutes(from, p) }))
		.filter((x) => x.walk <= 12)
		.sort((a, b) => a.walk - b.walk || a.p.name.localeCompare(b.p.name))
		.slice(0, 20);
	const key = (p: OsmPlace) => `${p.id}|${opts.goalWords ?? ""}`;
	const unknown = near.filter((x) => !fitCache.has(key(x.p)));
	if (unknown.length && opts.goalWords) {
		const answer = await (opts.ask ?? askOrNull)({
			task: FIT_TASK,
			input: {
				// Nothing about the user's purchases goes to the model: only the
				// places' public tags and the goal's words (docs/CONSENT.md).
				goalWords: opts.goalWords,
				places: unknown.map((x) => ({
					id: x.p.id,
					kind: x.p.kind,
					cuisine: x.p.cuisine,
					vegetarian: x.p.vegetarian,
				})),
			},
			schema: z.object({
				places: z.array(
					z.object({ id: z.string(), fit: z.boolean(), line: z.string() }),
				),
			}),
			budgetMs: 2500,
		});
		for (const a of answer?.places ?? []) {
			const ok = a.fit && a.line.length <= 60 && !/\d/.test(a.line);
			fitCache.set(`${a.id}|${opts.goalWords}`, ok ? a.line : null);
		}
	}
	return near
		.flatMap(({ p, walk }) => {
			const cached = fitCache.get(key(p));
			const fit = cached === undefined ? ruleFit(p) : cached;
			return fit
				? [{ name: p.name, kind: p.kind, walkMinutes: walk, fit }]
				: [];
		})
		.slice(0, opts.max ?? 3);
}
