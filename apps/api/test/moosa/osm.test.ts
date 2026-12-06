import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	fittingNearby,
	type OsmPlace,
	parseElements,
	placesAround,
	ruleFit,
} from "../../src/lib/moosa/osm";

const place = (over: Partial<OsmPlace> = {}): OsmPlace => ({
	id: "node/1",
	name: "Some Place",
	kind: "restaurant",
	cuisine: [],
	vegetarian: false,
	lat: 47.4875,
	lng: 19.058,
	...over,
});

const FROM = { lat: 47.4875, lng: 19.058 };
/** About `m` metres north of FROM. */
const north = (m: number) => ({ lat: FROM.lat + m / 111_320, lng: FROM.lng });

describe("parseElements", () => {
	it("reads a node's lat and lon", () => {
		const [p] = parseElements([
			{
				type: "node",
				id: 7,
				lat: 47.5,
				lon: 19.1,
				tags: { name: "Bakery One", shop: "bakery" },
			},
		]);
		assert.deepEqual(p, {
			id: "node/7",
			name: "Bakery One",
			kind: "bakery",
			cuisine: [],
			vegetarian: false,
			lat: 47.5,
			lng: 19.1,
		});
	});

	it("reads a way's center, cuisine list and diet", () => {
		const [p] = parseElements([
			{
				type: "way",
				id: 9,
				center: { lat: 47.6, lon: 19.2 },
				tags: {
					name: " Green ",
					amenity: "restaurant",
					cuisine: "Salad; Soup",
					"diet:vegan": "yes",
				},
			},
		]);
		assert.equal(p?.id, "way/9");
		assert.equal(p?.name, "Green");
		assert.equal(p?.lat, 47.6);
		assert.equal(p?.lng, 19.2);
		assert.deepEqual(p?.cuisine, ["salad", "soup"]);
		assert.equal(p?.vegetarian, true);
	});

	it("skips nameless places, places without a kind and without a position", () => {
		const out = parseElements([
			{ type: "node", id: 1, lat: 1, lon: 1, tags: { amenity: "cafe" } },
			{
				type: "node",
				id: 2,
				lat: 1,
				lon: 1,
				tags: { name: "  ", shop: "deli" },
			},
			{ type: "node", id: 3, lat: 1, lon: 1, tags: { name: "No kind" } },
			{ type: "node", id: 4, tags: { name: "No pos", amenity: "cafe" } },
		]);
		assert.deepEqual(out, []);
	});
});

describe("ruleFit", () => {
	it("a burger place does not fit", () => {
		assert.equal(ruleFit(place({ cuisine: ["burger"] })), null);
		// Heavy beats a vegetarian flag and a shop kind.
		assert.equal(
			ruleFit(place({ cuisine: ["pizza"], vegetarian: true })),
			null,
		);
	});

	it("a bakery or convenience shop gets a line without digits", () => {
		for (const kind of ["bakery", "convenience", "supermarket"]) {
			const line = ruleFit(place({ kind }));
			assert.ok(line, kind);
			assert.doesNotMatch(line, /\d/);
		}
	});

	it("soup gets the soup line", () => {
		const line = ruleFit(place({ cuisine: ["soup"] }));
		assert.match(line ?? "", /^Soup/);
	});

	it("vegetarian or light cuisine gets the lighter line", () => {
		assert.match(ruleFit(place({ vegetarian: true })) ?? "", /Lighter/);
		assert.match(ruleFit(place({ cuisine: ["salad"] })) ?? "", /Lighter/);
	});

	it("an unmarked restaurant does not fit", () => {
		assert.equal(ruleFit(place()), null);
	});
});

describe("placesAround", () => {
	const fail = (async () => {
		throw new Error("offline");
	}) as unknown as typeof fetch;

	it("a failing fetch with a snapshot key returns the snapshot at once", async () => {
		const out = await placesAround("burger-king-vamhaz", FROM, { fetch: fail });
		assert.ok(out.length > 0);
		for (const p of out) assert.ok(p.name.length > 0);
	});

	it("a failing fetch for an unknown key returns []", async () => {
		const out = await placesAround("unknown-spot-a", FROM, { fetch: fail });
		assert.deepEqual(out, []);
	});

	it("a non-ok response for an unknown key returns []", async () => {
		const bad = (async () =>
			new Response("no", { status: 503 })) as typeof fetch;
		assert.deepEqual(
			await placesAround("unknown-spot-b", FROM, { fetch: bad }),
			[],
		);
	});

	it("a live answer is parsed and cached for the next call", async () => {
		let calls = 0;
		const ok = (async () => {
			calls++;
			return new Response(
				JSON.stringify({
					elements: [
						{
							type: "node",
							id: 5,
							lat: 1,
							lon: 2,
							tags: { name: "Live", shop: "deli" },
						},
					],
				}),
			);
		}) as typeof fetch;
		const now = Date.now();
		const first = await placesAround("unknown-spot-c", FROM, {
			fetch: ok,
			now,
		});
		assert.deepEqual(
			first.map((p) => p.name),
			["Live"],
		);
		const afterFirst = calls;
		const second = await placesAround("unknown-spot-c", FROM, {
			fetch: fail,
			now,
		});
		assert.deepEqual(
			second.map((p) => p.name),
			["Live"],
		);
		assert.equal(calls, afterFirst);
	});

	it("a busy official server falls back to the other one", async () => {
		const split = (async (url: string | URL | Request) =>
			String(url).includes("overpass-api.de")
				? new Response("at capacity", { status: 502 })
				: new Response(
						JSON.stringify({
							elements: [
								{
									type: "node",
									id: 6,
									lat: 1,
									lon: 2,
									tags: { name: "Backup", amenity: "cafe" },
								},
							],
						}),
					)) as typeof fetch;
		const out = await placesAround("unknown-spot-d", FROM, { fetch: split });
		assert.deepEqual(
			out.map((p) => p.name),
			["Backup"],
		);
	});
});

describe("fittingNearby", () => {
	const bakery = (id: string, name: string, m: number) =>
		place({ id, name, kind: "bakery", ...north(m) });
	const opts = {
		goalWords: null,
		exclude: [] as string[],
	};

	it("excludes the usual shop and offered places by name, both directions", async () => {
		const out = await fittingNearby(
			[
				bakery("n/1", "Burger King Vámház", 100),
				bakery("n/2", "Tesco Expressz Kálvin tér", 100),
				bakery("n/3", "Kovács Bakery", 100),
				bakery("n/4", "Leves", 100),
			],
			FROM,
			{ ...opts, exclude: ["Burger King", "Tesco Expressz", "Leves Bar"] },
		);
		assert.deepEqual(
			out.map((p) => p.name),
			["Kovács Bakery"],
		);
	});

	it("keeps places within a 12 minute walk, nearest first, capped at max", async () => {
		const out = await fittingNearby(
			[
				bakery("n/1", "Far", 2000),
				bakery("n/2", "Mid", 400),
				bakery("n/3", "Near", 100),
				bakery("n/4", "Mid2", 500),
				bakery("n/5", "Near2", 150),
			],
			FROM,
			{ ...opts, max: 3 },
		);
		assert.deepEqual(
			out.map((p) => p.name),
			["Near", "Near2", "Mid"],
		);
		assert.ok(out.every((p) => p.walkMinutes <= 12));
		assert.equal(out[0]?.kind, "bakery");
		assert.ok(out[0]?.fit);
	});

	it("defaults to 3 places", async () => {
		const many = Array.from({ length: 6 }, (_, i) =>
			bakery(`d/${i}`, `Bakery ${i}`, 100 + i * 10),
		);
		assert.equal((await fittingNearby(many, FROM, opts)).length, 3);
	});

	it("drops places the rule says do not fit", async () => {
		const out = await fittingNearby(
			[
				place({ id: "r/1", name: "Plain", ...north(100) }),
				place({
					id: "r/2",
					name: "Burgers",
					cuisine: ["burger"],
					...north(100),
				}),
			],
			FROM,
			opts,
		);
		assert.deepEqual(out, []);
	});

	it("uses the model's lines, rejecting digits and lines over 60 chars", async () => {
		const goalWords = "Japan trip model-case";
		const long = "x".repeat(61);
		const out = await fittingNearby(
			[
				place({ id: "m/1", name: "Alpha", ...north(100) }),
				place({ id: "m/2", name: "Beta", ...north(150) }),
				place({ id: "m/3", name: "Gamma", ...north(200) }),
				place({ id: "m/4", name: "Delta", ...north(250) }),
			],
			FROM,
			{
				...opts,
				goalWords,
				max: 10,
				ask: (async () => ({
					places: [
						{ id: "m/1", fit: true, line: "Cheap lunch menu" },
						{ id: "m/2", fit: true, line: "Menu for 990 Ft" },
						{ id: "m/3", fit: true, line: long },
						{ id: "m/4", fit: false, line: "Not a fit" },
					],
				})) as never,
			},
		);
		assert.deepEqual(
			out.map((p) => [p.name, p.fit]),
			[["Alpha", "Cheap lunch menu"]],
		);
	});

	it("falls back to the rule when the model gives nothing", async () => {
		const out = await fittingNearby(
			[bakery("f/1", "Fallback Bakery", 100)],
			FROM,
			{ ...opts, goalWords: "fallback case", ask: (async () => null) as never },
		);
		assert.equal(out.length, 1);
		assert.doesNotMatch(out[0]?.fit ?? "", /\d/);
	});
});
