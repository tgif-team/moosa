import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	buildPersona,
	SEED_GOAL,
} from "../../../../packages/db/src/seed/persona";
import {
	isSameMerchant,
	MAX_WALK_MINUTES,
	minutesUntilClose,
	type PickInput,
	PLACES,
	type Place,
	pickAlternatives,
	placeSchema,
	walkFrom,
} from "../../src/lib/moosa/alternatives";

// Tuesday 1 December 2026, 17:15 in Budapest (UTC+1).
const TUESDAY = new Date("2026-12-01T16:15:00Z");
const huf = (amount: string) => ({ amount, currency: "HUF" });
const goal = { ...SEED_GOAL, id: "00000000-0000-4000-8000-000000000001" };

const demo: PickInput = {
	at: TUESDAY,
	usualCategory: "fast_food",
	// Median of the persona's long-Tuesday fast food purchases.
	usualCost: huf("2680"),
	placeType: "other",
	goals: [goal],
	recentMerchants: ["University canteen", "Spar", "Aldi", "Lidl"],
};

function place(id: string): Place {
	const found = PLACES.find((p) => p.id === id);
	assert.ok(found, id);
	return found;
}

/** A copy of a place with a made-up price, for tests not about prices. */
function priced(id: string, amount = "2000"): Place {
	return {
		...place(id),
		price: huf(amount),
		priceItem: "a test item",
		priceSource: { url: "https://example.com/menu", type: "official" },
	};
}

/** Budapest wall time in December. */
const dec = (day: number, time: string) =>
	new Date(`2026-12-${String(day).padStart(2, "0")}T${time}:00+01:00`);

describe("places list", () => {
	it("has unique ids and a source and check date per row", () => {
		assert.ok(PLACES.length >= 16);
		assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length);
		for (const p of PLACES) {
			assert.ok(["2026-12-05", "2026-12-06"].includes(p.checkedOn), p.id);
			if (p.priceSource) assert.match(p.priceSource.url, /^https:/);
			if (p.priceRange) {
				assert.match(p.priceRange.source.url, /^https:/);
				assert.ok(
					["2026-12-05", "2026-12-06"].includes(p.priceRange.source.checkedOn),
					p.id,
				);
				assert.ok(p.priceRange.min <= p.priceRange.max, p.id);
			}
			assert.match(p.hoursSource.url, /^https:/);
			assert.ok(p.lat !== undefined && p.lng !== undefined, p.id);
			// Within about 1.5 km of Fővám tér.
			assert.ok(Math.abs(p.lat - 47.4863) < 0.014, p.id);
			assert.ok(Math.abs(p.lng - 19.0581) < 0.02, p.id);
		}
	});
});

describe("price sources", () => {
	it("never takes a price from a delivery app or a map listing", () => {
		for (const p of PLACES) {
			for (const url of [p.priceSource?.url, p.priceRange?.source.url]) {
				if (url) assert.doesNotMatch(url, /wolt|foodora|google|semeny/i, p.id);
			}
		}
	});

	it("keeps places whose price is unknown, without one", () => {
		for (const id of [
			"manna-abc-vamhaz-korut",
			"bageri-raday",
			"bistro-38-raday",
			"corvinus-c-canteen",
		]) {
			const p = place(id);
			assert.equal(p.price, undefined, id);
			assert.equal(p.priceRange, undefined, id);
		}
	});
});

describe("demo moment", () => {
	it("names an open, cheaper place on the long Tuesday", () => {
		const picks = pickAlternatives(demo);
		assert.ok(picks.length >= 1 && picks.length <= 2);
		for (const pick of picks) {
			assert.ok(Number(pick.price.amount) < 2680);
			assert.ok(minutesUntilClose(place(pick.placeId), TUESDAY) > 0);
		}
		assert.deepEqual(
			picks.map((p) => p.placeId),
			["tesco-expressz-kalvin-ter", "leves-vamhaz-korut"],
		);
	});

	it("works with the persona's own merchants of the week", () => {
		const since = TUESDAY.getTime() - 7 * 24 * 60 * 60 * 1000;
		const recentMerchants = buildPersona(TUESDAY)
			.transactions.filter((t) => {
				const when = new Date(t.occurredAt).getTime();
				return when >= since && when <= TUESDAY.getTime();
			})
			.flatMap((t) => [t.merchantRaw, t.merchantName]);
		assert.ok(recentMerchants.length > 0);
		assert.ok(pickAlternatives({ ...demo, recentMerchants }).length >= 1);
	});

	it("words the line about the price and campus, without health talk", () => {
		const [first] = pickAlternatives(demo);
		assert.equal(
			first.line,
			"Tesco Expressz Kálvin tér near campus has a ready baguette for about 1 199 Ft, around 5 minutes' walk from campus.",
		);
		for (const p of PLACES.filter((p) => p.kind !== "clothes")) {
			const [pick] = pickAlternatives({
				...demo,
				at: dec(1, "13:00"),
				usualCost: huf("100000"),
				places: [p],
			});
			if (!p.price && !p.priceRange) {
				assert.equal(pick, undefined, p.id);
				continue;
			}
			assert.match(
				pick.line,
				/near campus has .*(for about [\d ]+ Ft|at [\d ]+–[\d ]+ Ft on its menu), around \d+ minutes' walk from campus\.$/,
			);
			assert.doesNotMatch(
				pick.line,
				/from you|health|calori|diet|\bfit\b|save|cheaper/i,
			);
		}
	});

	it("is deterministic whatever the list order", () => {
		assert.deepEqual(
			pickAlternatives({ ...demo, places: [...PLACES].reverse() }),
			pickAlternatives(demo),
		);
	});
});

describe("returns nothing rather than a wrong option", () => {
	const none: [string, Partial<PickInput>][] = [
		["unknown usual cost", { usualCost: null }],
		["zero usual cost", { usualCost: huf("0") }],
		["another currency", { usualCost: { amount: "2680", currency: "EUR" } }],
		["unknown category", { usualCategory: null }],
		["a category no place replaces", { usualCategory: "transport" }],
		["at home", { placeType: "home" }],
		["at the gym", { placeType: "gym" }],
		["nothing cheaper", { usualCost: huf("1199") }],
	];
	for (const [name, change] of none) {
		it(name, () => {
			assert.deepEqual(pickAlternatives({ ...demo, ...change }), []);
		});
	}
});

describe("public holidays", () => {
	const noon = (date: string) => new Date(`${date}T12:00:00Z`);
	const input = { ...demo, places: [place("tesco-expressz-kalvin-ter")] };

	it("offers nothing on any of them", () => {
		for (const date of [
			"2027-01-01",
			"2027-03-15",
			"2027-03-26", // Good Friday
			"2027-03-28", // Easter Sunday
			"2027-03-29",
			"2027-05-01",
			"2027-05-16", // Whit Sunday
			"2027-05-17",
			"2027-08-20",
			"2027-10-23",
			"2027-11-01",
			"2026-12-24",
			"2026-12-25",
			"2026-12-26",
			"2026-12-31",
			"2026-04-03", // Good Friday in another year
			"2026-05-25",
		]) {
			assert.deepEqual(
				pickAlternatives({ ...input, at: noon(date) }),
				[],
				date,
			);
		}
	});

	it("goes by the Budapest date, and offers on ordinary days", () => {
		// Already 15 March in Budapest.
		const late = new Date("2027-03-14T23:30:00Z");
		assert.deepEqual(pickAlternatives({ ...input, at: late }), []);
		for (const date of ["2027-03-16", "2027-03-25", "2027-05-18"]) {
			assert.equal(
				pickAlternatives({ ...input, at: noon(date) }).length,
				1,
				date,
			);
		}
	});
});

describe("opening hours", () => {
	it("handles closing after midnight", () => {
		const open = { open: "10:00", close: "02:00" };
		const night: Place = {
			...place("bageri-raday"),
			hours: {
				mon: open,
				tue: open,
				wed: open,
				thu: open,
				fri: open,
				sat: open,
				sun: open,
			},
		};
		assert.equal(minutesUntilClose(night, dec(2, "01:00")), 60);
		assert.equal(minutesUntilClose(night, dec(2, "02:00")), 0);
		assert.equal(minutesUntilClose(night, dec(1, "23:00")), 180);
	});

	it("handles a closed day", () => {
		// 7 December is a Monday.
		assert.equal(
			minutesUntilClose(place("annapurna-raday"), dec(7, "13:00")),
			0,
		);
		assert.ok(minutesUntilClose(place("annapurna-raday"), dec(8, "13:00")) > 0);
	});

	it("does not see an all-day shop as closing at midnight", () => {
		const manna = place("manna-abc-vamhaz-korut");
		assert.ok(minutesUntilClose(manna, dec(1, "23:59")) > 1440);
	});

	it("uses Budapest time in summer too", () => {
		// 17:15 UTC is 19:15 in Budapest in June: Bageri has closed.
		assert.equal(
			minutesUntilClose(place("bageri-raday"), new Date("2026-06-02T17:15Z")),
			0,
		);
	});

	it("leaves time to walk there and buy before closing", () => {
		const only = { ...demo, places: [priced("bageri-raday")] };
		// Closes 18:30, six minutes away, five to buy.
		assert.equal(pickAlternatives({ ...only, at: dec(1, "18:19") }).length, 1);
		assert.deepEqual(pickAlternatives({ ...only, at: dec(1, "18:20") }), []);
	});
});

describe("merchant history", () => {
	it("matches bank spellings by whole words", () => {
		assert.ok(isSameMerchant("MCDONALDS 118 KALVIN", "McDonald's"));
		assert.ok(isSameMerchant("MC DONALD'S", "McDonald's"));
		assert.ok(isSameMerchant("TESCO EXPRESSZ 41234 BUDAPEST", "Tesco"));
		assert.ok(isSameMerchant("ANNAPURNAETTEREM BP", "Annapurna"));
		assert.ok(!isSameMerchant("MCDONALDS 118 KALVIN", "Kálvin Pékség"));
		assert.ok(!isSameMerchant("BURGER KING", "Burger Project"));
	});

	it("catches run-together, truncated and aliased bank strings", () => {
		const cases: [string, string][] = [
			["TESCOEXPRESSZ", "tesco-expressz-kalvin-ter"],
			["TESCOEXPRESSZBUDAPEST", "tesco-expressz-kalvin-ter"],
			["TESCO41234 BUDAPEST", "tesco-expressz-kalvin-ter"],
			["MANNAABC 0-24", "manna-abc-vamhaz-korut"],
			["THE BURGER PROJ", "burger-project-kalvin"],
			["THEBURGERPROJ BP", "burger-project-kalvin"],
			["INDONESIA CULINARY", "indonesian-culinary-raday"],
			["HALIBURGER BAR", "hali-burger-raday"],
			["BISTRO38", "bistro-38-raday"],
			["RENZE ETTEREM", "ren-ze-raday"],
		];
		for (const [merchant, id] of cases) {
			const only = {
				...demo,
				at: dec(1, "13:00"),
				usualCost: huf("100000"),
				places: [priced(id)],
			};
			assert.equal(pickAlternatives(only).length, 1, id);
			assert.deepEqual(
				pickAlternatives({ ...only, recentMerchants: [merchant] }),
				[],
				merchant,
			);
		}
	});

	it("does not match unrelated shops", () => {
		const unrelated = [
			"TESCOMA ARKAD",
			"THE BURGER",
			"BURGER KING",
			"BISTRO",
			"BISTRO 21",
			"INDONESIAN MASSAGE",
			"MANNAFLORA",
			"HALIPIAC",
			"REN",
			"MCDONALDS 118 KALVIN",
			"SPAR BUDAPEST",
		];
		for (const p of PLACES) {
			for (const merchant of unrelated) {
				for (const alias of [p.name, ...p.merchantNames]) {
					assert.ok(!isSameMerchant(merchant, alias), `${merchant} / ${alias}`);
				}
			}
		}
	});

	it("never offers a place bought from in the last week", () => {
		const picks = pickAlternatives({
			...demo,
			recentMerchants: ["TESCO EXPRESSZ BUDAPEST"],
		});
		assert.deepEqual(
			picks.map((p) => p.placeId),
			["leves-vamhaz-korut", "hummusbar-egyetem-ter"],
		);
	});

	it("does not exclude a neighbour for sharing a square", () => {
		const picks = pickAlternatives({
			...demo,
			recentMerchants: ["MCDONALDS 118 KALVIN"],
		});
		assert.equal(picks[0]?.placeId, "tesco-expressz-kalvin-ter");
	});

	it("puts places never bought from first", () => {
		const picks = pickAlternatives({ ...demo, knownMerchants: ["Tesco"] });
		assert.deepEqual(
			picks.map((p) => p.placeId),
			["leves-vamhaz-korut", "hummusbar-egyetem-ter"],
		);
	});
});

describe("swap goals", () => {
	const swap = {
		id: goal.id,
		type: "swap" as const,
		originalWords: "bakery instead of fast food",
		situation: "after class",
		avoid: "fast food",
		prefer: "a bakery",
	};
	const input = {
		...demo,
		usualCost: huf("2000"),
		places: [priced("bageri-raday", "2500")],
	};

	it("may name a dearer place the goal asks for", () => {
		assert.equal(pickAlternatives({ ...input, goals: [swap] }).length, 1);
	});

	it("ignores a place the goal speaks against", () => {
		const dearer = (prefer: string) =>
			pickAlternatives({ ...input, goals: [{ ...swap, prefer }] });
		for (const prefer of [
			"cooking at home, not a bakery",
			"cooking at home instead of a bakery",
			"anything but a bakery",
			"I don't want a bakery",
			"no bakery",
		]) {
			assert.deepEqual(dearer(prefer), [], prefer);
		}
		assert.equal(dearer("not fast food, a bakery").length, 1);
		assert.equal(dearer("a bakery, not a restaurant").length, 1);
		const restaurant = {
			...input,
			places: [priced("ren-ze-raday", "2500")],
			at: dec(1, "13:00"),
			goals: [{ ...swap, prefer: "cooking at home, not a restaurant" }],
		};
		assert.deepEqual(pickAlternatives(restaurant), []);
	});

	it("stays strictly cheaper when there is a money goal", () => {
		assert.deepEqual(pickAlternatives({ ...input, goals: [swap, goal] }), []);
		assert.deepEqual(pickAlternatives({ ...input, goals: [] }), []);
	});
});

describe("by position (#147)", () => {
	// On Kálvin tér, at Zing Burger's door.
	const kalvin = { lat: 47.488936, lng: 19.06059 };
	// Astoria, a ten-minute walk north of campus.
	const astoria = { lat: 47.4945, lng: 19.0593 };

	it("names the nearest open, cheaper places within the walking limit", () => {
		const picks = pickAlternatives({ ...demo, position: kalvin });
		// Manna ABC has no known price and Zing's burgers reach above the usual
		// spend (#156), so neither is offered.
		assert.deepEqual(
			picks.map((p) => p.placeId),
			["tesco-expressz-kalvin-ter", "leves-vamhaz-korut"],
		);
		for (const pick of picks) {
			assert.ok(pick.walkMinutes <= MAX_WALK_MINUTES);
			assert.ok(Number(pick.price.amount) < 2680);
			assert.equal(pick.walkMinutes, walkFrom(kalvin, place(pick.placeId)));
			assert.match(pick.line, /minutes' walk away\.$/);
			assert.doesNotMatch(pick.line, /campus/);
		}
	});

	it("offers nothing when the user is far from every place", () => {
		// Óbuda, about six kilometres away.
		const obuda = { lat: 47.54, lng: 19.04 };
		assert.deepEqual(pickAlternatives({ ...demo, position: obuda }), []);
		assert.deepEqual(
			pickAlternatives({
				...demo,
				usualCategory: "shopping",
				usualCost: huf("20000"),
				position: obuda,
			}),
			[],
		);
	});

	it("leaves out a place beyond the limit even when it is cheaper", () => {
		const humana = place("humana-ferenc-korut");
		const walk = walkFrom(astoria, humana);
		assert.ok(walk !== null && walk > MAX_WALK_MINUTES);
		const picks = pickAlternatives({
			...demo,
			at: dec(1, "13:00"),
			usualCategory: "shopping",
			usualCost: huf("5000"),
			position: astoria,
		});
		assert.ok(!picks.some((p) => p.placeId === humana.id));
	});

	it("is not limited to campus purchases when the position is known", () => {
		assert.ok(
			pickAlternatives({ ...demo, placeType: "home", position: kalvin })
				.length >= 1,
		);
	});

	it("puts a place a swap goal asks for first, then distance", () => {
		const swap = {
			id: goal.id,
			type: "swap" as const,
			originalWords: "bakery instead of fast food",
			situation: "after class",
			avoid: "fast food",
			prefer: "a bakery",
		};
		const [first] = pickAlternatives({
			...demo,
			at: dec(1, "13:00"),
			goals: [swap],
			position: kalvin,
		});
		assert.equal(place(first.placeId).kind, "bakery");
	});
});

describe("without a position", () => {
	it("behaves as the campus list did", () => {
		assert.deepEqual(
			pickAlternatives({ ...demo, position: null }),
			pickAlternatives(demo),
		);
		const [first] = pickAlternatives(demo);
		assert.equal(first.walkMinutes, place(first.placeId).walkMinutes);
		assert.match(first.line, /walk from campus\.$/);
	});

	it("never names a clothes shop", () => {
		assert.deepEqual(
			pickAlternatives({
				...demo,
				at: dec(1, "13:00"),
				usualCategory: "shopping",
				usualCost: huf("20000"),
			}),
			[],
		);
	});
});

describe("clothes", () => {
	const astoria = { lat: 47.4945, lng: 19.0593 };
	const shopping = {
		...demo,
		at: dec(1, "13:00"),
		usualCategory: "shopping",
		usualCost: huf("5000"),
		position: astoria,
	};

	it("names a cheaper clothes shop near the user for a shopping purchase", () => {
		const picks = pickAlternatives(shopping);
		assert.deepEqual(
			picks.map((p) => p.placeId),
			["pepco-karoly-korut"],
		);
		assert.match(
			picks[0].line,
			/^Pepco Károly körút has a basic cotton T-shirt for about 1 800 Ft/,
		);
	});

	it("is cheaper only below the usual shopping purchase", () => {
		assert.deepEqual(
			pickAlternatives({ ...shopping, usualCost: huf("1800") }),
			[],
		);
	});

	it("never answers a food purchase", () => {
		for (const position of [astoria, { lat: 47.48317, lng: 19.06946 }]) {
			const picks = pickAlternatives({
				...demo,
				at: dec(1, "13:00"),
				usualCost: huf("100000"),
				position,
			});
			for (const pick of picks) {
				assert.notEqual(place(pick.placeId).kind, "clothes");
			}
		}
	});

	it("skips a shop bought from this week", () => {
		assert.deepEqual(
			pickAlternatives({ ...shopping, recentMerchants: ["PEPCO 1051 BP"] }),
			[],
		);
	});
});

describe("menu price ranges", () => {
	const zing = { ...demo, places: [place("zing-burger-kalvin")] };

	it("offers a place whose whole range is at or below the usual, in range words", () => {
		const [pick] = pickAlternatives({ ...zing, usualCost: huf("4000") });
		assert.equal(
			pick.line,
			"Zing Burger Kálvin near campus has burgers at 1 990–3 990 Ft on its menu, around 6 minutes' walk from campus.",
		);
		assert.deepEqual(pick.price, huf("3990"));
		assert.equal(
			pickAlternatives({ ...zing, usualCost: huf("3990") }).length,
			1,
		);
	});

	it("does not offer a range that straddles the usual as cheaper", () => {
		for (const usual of ["1990", "2680", "3989"]) {
			assert.deepEqual(
				pickAlternatives({ ...zing, usualCost: huf(usual) }),
				[],
				usual,
			);
		}
	});

	it("never offers a place with no known price", () => {
		const manna = place("manna-abc-vamhaz-korut");
		assert.deepEqual(
			pickAlternatives({ ...demo, usualCost: huf("100000"), places: [manna] }),
			[],
		);
		// Not even for a swap goal that asks for this kind of place.
		const swap = {
			id: goal.id,
			type: "swap" as const,
			originalWords: "supermarket instead of fast food",
			situation: "after class",
			avoid: "fast food",
			prefer: "the supermarket",
		};
		assert.deepEqual(
			pickAlternatives({ ...demo, goals: [swap], places: [manna] }),
			[],
		);
		assert.equal(
			pickAlternatives({
				...demo,
				goals: [swap],
				places: [priced(manna.id, "3000")],
			}).length,
			1,
		);
	});

	it("keeps the exact-price path as it was", () => {
		const tesco = { ...demo, places: [place("tesco-expressz-kalvin-ter")] };
		const [pick] = pickAlternatives({ ...tesco, usualCost: huf("1200") });
		assert.equal(
			pick.line,
			"Tesco Expressz Kálvin tér near campus has a ready baguette for about 1 199 Ft, around 5 minutes' walk from campus.",
		);
		assert.deepEqual(pick.price, huf("1199"));
		// Strictly below: the same price is not cheaper.
		assert.deepEqual(
			pickAlternatives({ ...tesco, usualCost: huf("1199") }),
			[],
		);
	});

	it("rejects a range whose min is above its max, and a lone price", () => {
		const zing = place("zing-burger-kalvin");
		assert.ok(zing.priceRange);
		const bad = { ...zing, priceRange: { ...zing.priceRange, min: 5000 } };
		assert.equal(placeSchema.safeParse(bad).success, false);
		const lone = {
			...place("tesco-expressz-kalvin-ter"),
			priceSource: undefined,
		};
		assert.equal(placeSchema.safeParse(lone).success, false);
	});
});

describe("clothes after a Pause (#147)", () => {
	const shops = [place("humana-ferenc-korut"), place("pepco-karoly-korut")];
	const pause: PickInput = {
		at: dec(6, "21:30"), // Sunday night: both shops are closed
		usualCategory: "shopping",
		usualCost: huf("15990"),
		placeType: null,
		goals: [],
		recentMerchants: [],
		places: [...PLACES],
		kinds: ["clothes"],
		later: true,
	};

	it("names a cheaper clothes shop near campus even when it is closed now", () => {
		const picks = pickAlternatives(pause);
		assert.ok(picks.length > 0);
		for (const pick of picks) {
			assert.equal(place(pick.placeId).kind, "clothes");
			assert.match(
				pick.line,
				/^If you still need something, .+ near campus has .+ minutes' walk from campus\.$/,
			);
		}
	});

	it("still needs the shop to be open now without `later`", () => {
		assert.deepEqual(
			pickAlternatives({ ...pause, places: shops, later: false }),
			[],
		);
	});

	it("works on a public holiday, since it is for another day", () => {
		assert.ok(
			pickAlternatives({ ...pause, places: shops, at: dec(25, "12:00") })
				.length > 0,
		);
	});

	it("is never offered for a basket that is cheaper already", () => {
		assert.deepEqual(
			pickAlternatives({ ...pause, places: shops, usualCost: huf("1000") }),
			[],
		);
	});
});
