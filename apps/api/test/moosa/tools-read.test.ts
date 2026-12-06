import assert from "node:assert/strict";
import { test } from "node:test";
import { maskPeople } from "../../src/lib/money/store";
import type { AskPack, AskRefs } from "../../src/lib/moosa/ask";
import type { PurchaseRow } from "../../src/lib/moosa/purchases";
import type { ReportData, ReportRow } from "../../src/lib/moosa/report";
import { readTools } from "../../src/lib/moosa/tools/read";
import type { ToolCtx } from "../../src/lib/moosa/tools/types";

const today = "2026-12-06";

const ctxOf = (over: Partial<ToolCtx> = {}): ToolCtx => ({
	userId: "u1",
	at: new Date("2026-12-06T10:00:00Z"),
	today,
	lang: "en",
	calendar: true,
	question: "q",
	history: [],
	pack: { told: [] } as unknown as AskPack,
	refs: {
		purchases: new Map(),
		goals: new Map(),
		patterns: new Map(),
		told: new Map(),
	} as AskRefs,
	...over,
});

const prow = (i: number, over: Partial<PurchaseRow> = {}): PurchaseRow => ({
	id: `t${i}`,
	merchantRaw: "WOLT",
	merchantName: "Wolt",
	category: "delivery",
	amount: "1000.00",
	currency: "HUF",
	occurredAt: new Date(`2026-12-0${(i % 5) + 1}T12:30:00Z`),
	dateOnly: false,
	fixedCost: false,
	source: "card",
	...over,
});

const rrow = (i: number, over: Partial<ReportRow> = {}): ReportRow => ({
	id: `s${i}`,
	amount: "1000.00",
	currency: "HUF",
	shop: "Wolt",
	category: "delivery",
	occurredAt: new Date("2026-12-02T12:30:00Z"),
	dateOnly: false,
	fixedCost: false,
	...over,
});

const data = (
	rows: ReportRow[],
	days: ReportData["days"] = new Map(),
): ReportData => ({ rows, firstDay: "2026-01-01", days, specialDays: [] });

const tools = (deps: Parameters<typeof readTools>[0] = {}) => {
	const all = readTools({
		hidden: async () => new Map(),
		reportData: async () => data([]),
		purchases: async () => [],
		lookup: async () => ({ what: "none", count: 0 }),
		realNames: async () => new Map(),
		events: async () => [],
		people: async () => [],
		...deps,
	});
	const by = (name: string) => {
		const t = all.find((x) => x.name === name);
		assert.ok(t, name);
		return (args: Record<string, unknown>, ctx = ctxOf()) =>
			t.run(t.args.parse(args), ctx);
	};
	return { all, by };
};

test("the tools come in a fixed order, each described", () => {
	const { all } = tools();
	assert.deepEqual(
		all.map((t) => t.name),
		[
			"spending",
			"purchases",
			"day",
			"calendar",
			"pauses",
			"told",
			"open_questions",
		],
	);
	for (const t of all) {
		assert.equal(t.kind, "read");
		assert.ok(t.description.length > 20);
	}
});

test("spending gives shares", async () => {
	const rows = [
		rrow(1, { amount: "61200.00", category: "delivery", shop: "Wolt" }),
		rrow(2, { amount: "38400.00", category: "groceries", shop: "Spar" }),
	];
	const out = (await tools({
		reportData: async () => data(rows),
	}).by("spending")({ from: "2026-12-01", to: "2026-12-06" })) as {
		categories: { share: string; amount: string }[];
		shops: { share: string }[];
		count: number;
	};
	assert.deepEqual(
		out.categories.map((c) => c.share),
		["61", "39"],
	);
	assert.deepEqual(
		out.shops.map((c) => c.share),
		["61", "39"],
	);
	assert.equal(out.categories[0]?.amount, "61200.00");
	assert.equal(out.count, 2);
});

test("spending for a category nobody bought is empty, not an error", async () => {
	const out = await tools({
		reportData: async () => data([rrow(1)]),
	}).by("spending")({
		from: "2026-12-01",
		to: "2026-12-06",
		category: "nothing_like_it",
	});
	assert.equal(out.count, 0);
});

test("spending narrows to a category with its share", async () => {
	const rows = [
		rrow(1, { amount: "60.00", category: "delivery" }),
		rrow(2, { amount: "40.00", category: "groceries", shop: "Spar" }),
	];
	const out = (await tools({
		reportData: async () => data(rows),
	}).by("spending")({
		from: "2026-12-01",
		to: "2026-12-06",
		category: "groceries",
	})) as { focus: { purchases: number; share: string }; count: number };
	assert.equal(out.focus.purchases, 1);
	assert.equal(out.focus.share, "40%");
	assert.equal(out.count, 2);
});

test("purchases filters and refs", async () => {
	const rows = [
		prow(1, { merchantName: "Wolt", merchantRaw: "WOLT" }),
		prow(2, {
			merchantName: "Spar",
			merchantRaw: "SPAR",
			category: "groceries",
		}),
		prow(3, { merchantName: "Wolt", merchantRaw: "WOLT" }),
		prow(4, {
			merchantName: "Lidl",
			merchantRaw: "LIDL",
			category: "groceries",
		}),
		prow(5, { merchantName: "Cafe", merchantRaw: "CAFE", category: "coffee" }),
	];
	const ctx = ctxOf();
	const out = (await tools({ purchases: async () => rows }).by("purchases")(
		{ from: "2026-12-01", to: "2026-12-06", shop: "wolt" },
		ctx,
	)) as { count: number; sum: string; rows: { ref: string }[] };
	assert.equal(out.count, 2);
	assert.equal(out.sum, "2000.00");
	assert.deepEqual(
		out.rows.map((r) => r.ref),
		["r1", "r2"],
	);
	assert.deepEqual(
		[...ctx.refs.purchases].map(([ref, p]) => [ref, p.id]).sort(),
		[
			["r1", "t3"],
			["r2", "t1"],
		].sort(),
	);
	assert.ok(ctx.refs.purchases.get("r1")?.title.includes("Wolt"));
});

test("purchases reuse a ref for the same purchase", async () => {
	const ctx = ctxOf();
	const run = tools({ purchases: async () => [prow(1)] }).by("purchases");
	await run({ from: "2026-12-01", to: "2026-12-06" }, ctx);
	await run({ from: "2026-12-01", to: "2026-12-06" }, ctx);
	assert.equal(ctx.refs.purchases.size, 1);
});

test("a purchase that already has a ref keeps it", async () => {
	const ctx = ctxOf();
	ctx.refs.purchases.set("p3", { id: "t1", title: "Wolt" });
	ctx.refs.purchases.set("o2", { id: "t2", title: "Wolt" });
	const out = (await tools({
		purchases: async () => [prow(1), prow(2), prow(3)],
	}).by("purchases")({ from: "2026-12-01", to: "2026-12-06" }, ctx)) as {
		rows: { ref: string }[];
	};
	assert.deepEqual(out.rows.map((r) => r.ref).sort(), ["o2", "p3", "r1"]);
	assert.equal(ctx.refs.purchases.size, 3);
});

test("spending hands out refs for biggest and impulse, never raw ids", async () => {
	const rows = [
		rrow(1, { id: "secret-1", amount: "9000.00" }),
		rrow(2, {
			id: "secret-2",
			amount: "100.00",
			category: "groceries",
			shop: "Spar",
		}),
	];
	const ctx = ctxOf();
	const out = await tools({ reportData: async () => data(rows) }).by(
		"spending",
	)({ from: "2026-12-01", to: "2026-12-06" }, ctx);
	const biggest = out.biggest as { ref: string }[];
	assert.deepEqual(
		biggest.map((b) => b.ref),
		["r1", "r2"],
	);
	assert.equal(ctx.refs.purchases.get("r1")?.id, "secret-1");
	assert.ok("impulse" in out);
	assert.ok(!JSON.stringify(out).includes("secret-"));
	assert.equal(ctx.refs.purchases.size, 2);
});

test("purchases caps at 30 with cut", async () => {
	const rows = Array.from({ length: 35 }, (_, i) => prow(i));
	const out = (await tools({ purchases: async () => rows }).by("purchases")({
		from: "2026-12-01",
		to: "2026-12-06",
	})) as { count: number; cut?: boolean; rows: unknown[] };
	assert.equal(out.rows.length, 30);
	assert.equal(out.count, 35);
	assert.equal(out.cut, true);
});

test("purchases filter by amount, time of day, said and uncategorised", async () => {
	const rows = [
		prow(1, { amount: "500.00" }),
		prow(2, {
			amount: "5000.00",
			occurredAt: new Date("2026-12-02T21:30:00Z"),
		}),
		prow(3, { amount: "9000.00", category: null, merchantName: "Corner" }),
	];
	const run = tools({
		purchases: async () => rows,
		reportData: async () =>
			data([rrow(2, { id: "t2", said: "impulse", label: "friends" })]),
	}).by("purchases");
	const range = { from: "2026-12-01", to: "2026-12-06" };
	assert.equal(
		((await run({ ...range, min: 1000 })) as { count: number }).count,
		2,
	);
	assert.equal(
		((await run({ ...range, max: 1000 })) as { count: number }).count,
		1,
	);
	assert.equal(
		((await run({ ...range, timeOfDay: "night" })) as { count: number }).count,
		1,
	);
	assert.equal(
		((await run({ ...range, uncategorised: true })) as { count: number }).count,
		1,
	);
	const labelled = (await run({ ...range, label: "friends" })) as {
		count: number;
		rows: { said: string }[];
	};
	assert.equal(labelled.count, 1);
	assert.equal(labelled.rows[0]?.said, "impulse");
});

test("transfers are left out unless asked", async () => {
	const rows = [
		prow(1),
		prow(2, {
			category: "transfer",
			merchantName: "Rent share",
			merchantRaw: "Rent share",
			source: "card",
			fixedCost: true,
		}),
		prow(3, {
			category: "rent",
			merchantName: "Landlord Kft",
			merchantRaw: "Landlord Kft",
			fixedCost: true,
		}),
	];
	const run = tools({ purchases: async () => rows }).by("purchases");
	const range = { from: "2026-12-01", to: "2026-12-06" };
	assert.equal(((await run(range)) as { count: number }).count, 1);
	assert.equal(
		((await run({ ...range, category: "transfer" })) as { count: number })
			.count,
		1,
	);
	assert.equal(
		((await run({ ...range, category: "rent" })) as { count: number }).count,
		1,
	);
	assert.equal(
		((await run({ ...range, shop: "landlord" })) as { count: number }).count,
		1,
	);
});

test("unknown shop or category is an empty result", async () => {
	const run = tools({ purchases: async () => [prow(1)] }).by("purchases");
	const range = { from: "2026-12-01", to: "2026-12-06" };
	for (const extra of [{ shop: "nowhere" }, { category: "nonsense" }]) {
		const out = (await run({ ...range, ...extra })) as {
			count: number;
			rows: unknown[];
		};
		assert.equal(out.count, 0);
		assert.deepEqual(out.rows, []);
	}
});

test("person payment is masked", async () => {
	const rows = [
		prow(1, {
			source: "bank",
			category: null,
			merchantName: "GASPAR ANNA",
			merchantRaw: "GASPAR ANNA",
		}),
	];
	const ctx = ctxOf();
	const out = await tools({
		purchases: async () => maskPeople(rows, new Map()),
	}).by("purchases")({ from: "2026-12-01", to: "2026-12-06" }, ctx);
	const text = JSON.stringify(out) + JSON.stringify([...ctx.refs.purchases]);
	assert.ok(!/gaspar/i.test(text), text);
});

test("calendar off hides calendar facts", async () => {
	const facts = new Map([
		[
			"2026-12-04",
			{
				hoursBooked: 8,
				longDay: true,
				deadline: true,
				special: "trip",
				reasons: ["Booked until 19:00"],
				score: 55,
				feel: "tired",
			},
		],
	]);
	const review = {
		score: 55,
		contributors: [
			{
				key: "day_fit",
				value: 0.2,
				reason: "With a long day, spending ran high",
			},
			{ key: "rhythm", value: 0.5, reason: "Close to your usual" },
		],
	};
	const deps = {
		reportData: async () => data([rrow(1)], facts),
		lookup: async () => ({ what: "day", review, rows: [] }),
	};
	const off = JSON.stringify(
		await tools(deps).by("day")(
			{ date: "2026-12-04" },
			ctxOf({ calendar: false }),
		),
	);
	for (const word of [
		"hoursBooked",
		"longDay",
		"deadline",
		"trip",
		"Booked until",
		"long day",
	])
		assert.ok(!off.includes(word), `${word} in ${off}`);
	assert.ok(off.includes("Close to your usual"));
	assert.ok(off.includes("tired"));
	const on = JSON.stringify(
		await tools(deps).by("day")({ date: "2026-12-04" }, ctxOf()),
	);
	assert.ok(on.includes("hoursBooked"));
	assert.ok(on.includes("Booked until"));
});

test("bad dates are clamped or swapped", async () => {
	let seen: string[] = [];
	const run = tools({
		purchases: async (_u, from, to) => {
			seen = [from, to];
			return [];
		},
	}).by("purchases");
	await run({ from: "2026-12-05", to: "2026-12-01" });
	assert.deepEqual(seen, ["2026-12-01", "2026-12-05"]);
	await run({ from: "2026-01-01", to: "2027-05-01" });
	assert.deepEqual(seen, ["2026-11-06", "2026-12-06"]);
	await run({ from: "last month", to: "soon" });
	assert.deepEqual(seen, ["2026-11-07", "2026-12-06"]);

	let asked: string[] = [];
	const spend = tools({
		reportData: async (_u, from, to, daysFrom) => {
			asked = [from, to, daysFrom];
			return data([]);
		},
	}).by("spending");
	const out = (await spend({ from: "2026-12-05", to: "2026-12-01" })) as {
		from: string;
		to: string;
	};
	assert.deepEqual([out.from, out.to], ["2026-12-01", "2026-12-05"]);
	assert.equal(asked[1], today);
});

test("day, pauses and told go through the lookup with the right ask", async () => {
	const seen: Record<string, unknown>[] = [];
	const lookup = async (
		_u: string,
		ask: Record<string, unknown>,
		_at: Date,
		_refs: AskRefs,
	) => {
		seen.push(ask);
		return { what: ask.what as string, count: 0 };
	};
	const { by } = tools({ lookup: lookup as never });
	const ctx = ctxOf({
		pack: {
			told: [
				{ ref: "t1", words: "Prague trip with Anna", about: "Wizz Air" },
				{ ref: "t2", words: "rent", about: "landlord" },
			],
		} as unknown as AskPack,
	});
	await by("pauses")({}, ctx);
	await by("told")({ query: "what did I say about the Prague trip" }, ctx);
	assert.equal(seen[0]?.what, "pauses");
	assert.equal(seen[1]?.what, "told");
	assert.deepEqual(seen[1]?.told, ["t1"]);
});

const coolTour = (over: Partial<PurchaseRow> = {}) =>
	prow(1, {
		category: null,
		merchantName: "COOLTOUR BAR",
		merchantRaw: "COOLTOUR BAR BUDAPEST",
		...over,
	});

test("an uncategorised shop the user names is found, masked and marked named", async () => {
	const ctx = ctxOf({ question: "how much at cooltour bar" });
	const out = (await tools({ purchases: async () => [coolTour()] }).by(
		"purchases",
	)({ from: "2026-12-01", to: "2026-12-06", shop: "cooltour bar" }, ctx)) as {
		count: number;
		rows: { named?: boolean; merchant: string | null }[];
	};
	assert.equal(out.count, 1);
	assert.equal(out.rows[0]?.named, true);
	assert.equal(out.rows[0]?.merchant, null);
	assert.ok(!/cooltour/i.test(JSON.stringify(out.rows)), "no raw name");
	assert.equal(ctx.refs.purchases.get("r1")?.named, true);
});

test("a shop word that is only part of a name, or too short, finds nothing", async () => {
	for (const [question, shop] of [
		["how much at cool", "cool"],
		["how much at co", "co"],
	]) {
		const out = (await tools({ purchases: async () => [coolTour()] }).by(
			"purchases",
		)({ from: "2026-12-01", to: "2026-12-06", shop }, ctxOf({ question }))) as {
			count: number;
		};
		assert.equal(out.count, 0, shop);
	}
});

test("an uncategorised shop the user did not name is not found", async () => {
	const ctx = ctxOf({ question: "what did i buy last week" });
	const out = (await tools({ purchases: async () => [coolTour()] }).by(
		"purchases",
	)({ from: "2026-12-01", to: "2026-12-06", shop: "cooltour bar" }, ctx)) as {
		count: number;
	};
	assert.equal(out.count, 0);
});

test("a person payment the user names is found and still masked", async () => {
	const row = prow(1, {
		source: "bank",
		category: null,
		merchantName: "GASPAR ANNA",
		merchantRaw: "GASPAR ANNA",
	});
	const masked = maskPeople([row], new Map());
	assert.ok(!/gaspar/i.test(JSON.stringify(masked)));
	const ctx = ctxOf({ question: "what did i send to Gáspár Anna" });
	const out = await tools({
		purchases: async () => masked,
		realNames: async () => new Map([[row.id, "GASPAR ANNA"]]),
	}).by("purchases")(
		{ from: "2026-12-01", to: "2026-12-06", shop: "gáspár" },
		ctx,
	);
	const text = JSON.stringify(out) + JSON.stringify([...ctx.refs.purchases]);
	assert.equal((out as { count: number }).count, 1);
	assert.ok(!/gaspar|gáspár/i.test(text), text);
	assert.equal(ctx.refs.purchases.get("r1")?.named, true);
	const unasked = await tools({
		purchases: async () => masked,
		realNames: async () => {
			throw new Error("names read without the user naming anyone");
		},
	}).by("purchases")(
		{ from: "2026-12-01", to: "2026-12-06", shop: "gaspar" },
		ctxOf({ question: "who did i send money to" }),
	);
	assert.equal((unasked as { count: number }).count, 0);
});

test("open_questions hands out ids and goals, never a name", async () => {
	const out = await tools({
		questions: async () => [
			{
				id: "q1",
				title: "Gaspar Anna",
				names: ["Gaspar Anna"],
				count: 3,
				total: { amount: "9000.00", currency: "HUF" },
				question: "Who is Gaspar Anna?",
				offer: null,
				offerLabel: null,
			},
			{
				id: "q2",
				title: "Delivery",
				names: ["Wolt"],
				count: 5,
				total: { amount: "20000.00", currency: "HUF" },
				question: "Cut delivery?",
				offer: {
					type: "limit",
					originalWords: "less delivery",
					subject: "delivery",
					cap: { amount: "20000.00", currency: "HUF" },
					period: "week",
				} as never,
				offerLabel: "Limit delivery",
			},
		],
	}).by("open_questions")({});
	const text = JSON.stringify(out);
	assert.ok(!/gaspar|wolt/i.test(text), text);
	assert.deepEqual((out as { questions: { id: string }[] }).questions, [
		{
			id: "q2",
			goal: "Limit delivery",
			purchases: 5,
			total: { amount: "20000.00", currency: "HUF" },
		},
	]);
});

const ev = (
	title: string,
	startsAt: string,
	endsAt: string,
	kind: "class" | "deadline" | "all_day" = "class",
) => ({ kind, title, startsAt: new Date(startsAt), endsAt: new Date(endsAt) });

test("calendar lists coming events by day, with a person's name masked", async () => {
	const asked: Date[] = [];
	const out = (await tools({
		events: async (_u, lo, hi) => {
			asked.push(lo, hi);
			return [
				ev("Dinner with Anna", "2026-12-08T18:00:00Z", "2026-12-08T20:00:00Z"),
				ev("Dinner with Anna", "2026-12-08T18:00:00Z", "2026-12-08T20:00:00Z"),
				ev(
					"Thesis",
					"2026-12-09T22:59:00Z",
					"2026-12-09T22:59:00Z",
					"deadline",
				),
				ev(
					"Ski trip",
					"2026-12-09T23:00:00Z",
					"2026-12-12T23:00:00Z",
					"all_day",
				),
			];
		},
		people: async () => ["Kovács Anna"],
	}).by("calendar")({ from: "2026-12-07", to: "2026-12-13" })) as {
		count: number;
		days: { day: string; when: string; events: Record<string, unknown>[] }[];
	};
	assert.deepEqual(
		asked.map((d) => d.toISOString()),
		["2026-12-06T23:00:00.000Z", "2026-12-13T23:00:00.000Z"],
	);
	assert.equal(out.count, 3);
	assert.deepEqual(out.days, [
		{
			date: "2026-12-08",
			day: "Tuesday 8 December",
			when: "coming",
			events: [{ title: "Dinner with someone", from: "19:00", to: "21:00" }],
		},
		{
			date: "2026-12-09",
			day: "Wednesday 9 December",
			when: "coming",
			events: [{ title: "Thesis", deadline: true, at: "23:59" }],
		},
		{
			date: "2026-12-10",
			day: "Thursday 10 December",
			when: "coming",
			events: [{ title: "Ski trip", allDay: true }],
		},
	]);
});

test("calendar reads nothing with the calendar switch off", async () => {
	let read = false;
	const out = await tools({
		events: async () => {
			read = true;
			return [ev("Dentist", "2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")];
		},
	}).by("calendar")(
		{ from: "2026-12-07", to: "2026-12-13" },
		ctxOf({ calendar: false }),
	);
	assert.equal(read, false);
	assert.ok(!JSON.stringify(out).includes("Dentist"));
	assert.ok("off" in out);
});

test("calendar keeps the range to 31 days", async () => {
	let hi: Date | undefined;
	await tools({
		events: async (_u, _lo, h) => {
			hi = h;
			return [];
		},
	}).by("calendar")({ from: "2026-12-01", to: "2027-06-01" });
	assert.equal(hi?.toISOString(), "2026-12-31T23:00:00.000Z");
});
