import assert from "node:assert/strict";
import { test } from "node:test";
import type { MoosaViewing } from "@moosa/shared";
import {
	type Candidate,
	candidatesFor,
	checkedPick,
	differ,
	rulePick,
	SUGGEST_TASK,
	SUGGESTIONS_MAX,
} from "../../src/lib/conversations/suggest";
import type { ReportData, ReportRow } from "../../src/lib/moosa/report";
import {
	type SuggestDeps,
	suggestionsFor,
	viewingOf,
} from "../../src/routes/moosa-suggestions";

const NOW = new Date("2026-12-10T12:00:00Z");
const TODAY = "2026-12-10";

let n = 0;
function row(over: Partial<ReportRow> & { day: string }): ReportRow {
	const { day, ...rest } = over;
	n++;
	return {
		id: `r${n}`,
		amount: "3450",
		currency: "HUF",
		shop: "Lidl",
		category: "groceries",
		occurredAt: new Date(`${day}T12:00:00Z`),
		dateOnly: false,
		fixedCost: false,
		said: null,
		label: null,
		pattern: null,
		...rest,
	};
}

function month(): ReportData {
	const rows: ReportRow[] = [
		row({ day: "2026-12-01" }),
		row({ day: "2026-12-03" }),
		row({ day: "2026-12-05", said: "impulse" }),
		row({ day: "2026-12-08" }),
		row({
			day: "2026-12-02",
			shop: "Wolt",
			category: "delivery",
			amount: "4200",
		}),
		row({
			day: "2026-12-04",
			shop: "Wolt",
			category: "delivery",
			amount: "5100",
			said: "impulse",
		}),
		row({
			day: "2026-12-09",
			shop: "Wolt",
			category: "delivery",
			amount: "3900",
			said: "impulse",
		}),
		row({
			day: "2026-12-06",
			shop: "Bank transfer",
			category: "other",
			amount: "1500",
		}),
		row({
			day: "2026-12-07",
			shop: "Tesco",
			category: "groceries",
			amount: "2000",
		}),
	];
	return { rows, firstDay: "2026-12-01", days: new Map(), specialDays: [] };
}

const empty = (): ReportData => ({
	rows: [],
	firstDay: null,
	days: new Map(),
	specialDays: [],
});

type Last = { keys: string[]; questions: string[] };
type Model = SuggestDeps["model"];

function deps(over: Partial<SuggestDeps> = {}) {
	const store = new Map<string, Last>();
	const remembered: { screen: string; set: Last }[] = [];
	const d: SuggestDeps = {
		load: async () => month(),
		aiOn: async () => false,
		model: async () => {
			throw new Error("model must not be called");
		},
		last: async (_u, screen) => store.get(screen) ?? null,
		remember: async (_u, screen, set) => {
			store.set(screen, set);
			remembered.push({ screen, set });
		},
		now: () => NOW,
		...over,
	};
	return { d, store, remembered };
}

const aiDeps = (model: Model, over: Partial<SuggestDeps> = {}) =>
	deps({ aiOn: async () => true, model, ...over });

const none = null;
const purchase: MoosaViewing = { screen: "purchase", label: "Lidl · 3 450 Ft" };

// 1. candidatesFor

test("candidatesFor lists shop, category and impulse questions for a real month", () => {
	const c = candidatesFor(month(), TODAY, none);
	const qs = c.map((x) => x.question);
	assert.ok(qs.includes("How much did I spend at Lidl this month?"));
	assert.ok(qs.some((q) => /^What did I spend on .+ this month\?$/.test(q)));
	assert.ok(qs.includes("Which purchases this month were impulse buys?"));
	assert.ok(c.every((x) => !x.screen));
});

test("the shop question is for the top shop and never Bank transfer", () => {
	const data = month();
	data.rows.push(
		row({
			day: "2026-12-06",
			shop: "Bank transfer",
			category: "other",
			amount: "900000",
		}),
		row({
			day: "2026-12-07",
			shop: "Bank transfer",
			category: "other",
			amount: "900000",
		}),
	);
	const c = candidatesFor(data, TODAY, none);
	assert.ok(c.every((x) => !/bank transfer/i.test(x.question)));
	assert.ok(c.every((x) => !/bank transfer/i.test(x.fact)));
	assert.ok(c.some((x) => x.key.startsWith("shop-month:")));
});

test("screen candidates come first and are marked screen", () => {
	const cases: [MoosaViewing, string][] = [
		[purchase, "How often do I buy at Lidl?"],
		[{ screen: "goals", label: "Goals" }, "How am I doing on my goals?"],
		[
			{ screen: "day", label: "Yesterday" },
			"Why did yesterday score the way it did?",
		],
	];
	for (const [viewing, q] of cases) {
		const c = candidatesFor(month(), TODAY, viewing);
		assert.equal(c[0]?.question, q);
		assert.equal(c[0]?.screen, true);
		const firstOther = c.findIndex((x) => !x.screen);
		assert.ok(c.slice(firstOther).every((x) => !x.screen));
		assert.ok(c.some((x) => !x.screen));
	}
});

test("a purchase candidate also offers the planned question", () => {
	const c = candidatesFor(month(), TODAY, purchase);
	assert.ok(
		c.some((x) => x.key === "purchase-planned" && x.screen),
		"purchase-planned",
	);
});

test("candidates have no duplicate keys or questions and stay within 80 chars", () => {
	for (const viewing of [
		none,
		purchase,
		{ screen: "days", label: "Your days" } as MoosaViewing,
		{ screen: "money", label: "Money" } as MoosaViewing,
	]) {
		const c = candidatesFor(month(), TODAY, viewing);
		assert.equal(new Set(c.map((x) => x.key)).size, c.length);
		assert.equal(new Set(c.map((x) => x.question)).size, c.length);
		assert.ok(c.every((x) => x.question.length <= 80));
		assert.ok(c.every((x) => x.fact.length > 0));
	}
});

test("an over-long shop name makes no purchase shop question", () => {
	const c = candidatesFor(month(), TODAY, {
		screen: "purchase",
		label: `${"A".repeat(90)} · 100 Ft`,
	});
	assert.ok(c.every((x) => x.question.length <= 80));
	assert.ok(!c.some((x) => x.key.startsWith("shop-often:")));
});

test("empty data gives nothing, or only screen candidates", () => {
	assert.deepEqual(candidatesFor(empty(), TODAY, none), []);
	const c = candidatesFor(empty(), TODAY, {
		screen: "goals",
		label: "Goals",
	});
	assert.ok(c.length > 0 && c.every((x) => x.screen));
});

test("fixed costs are left out of the questions", () => {
	const data = month();
	for (const r of data.rows) r.fixedCost = true;
	assert.deepEqual(candidatesFor(data, TODAY, none), []);
});

// rulePick / differ

test("rulePick puts screen candidates first, then fresh ones, and caps at 4", () => {
	const c = candidatesFor(month(), TODAY, purchase);
	const pick = rulePick(c, []);
	assert.equal(pick.length, SUGGESTIONS_MAX);
	assert.ok(pick[0]?.screen && pick[1]?.screen);
	const again = rulePick(
		c,
		pick.map((p) => p.key),
	);
	assert.notDeepEqual(
		again.map((p) => p.key).sort(),
		pick.map((p) => p.key).sort(),
	);
});

test("differ swaps one in when the set equals the last one", () => {
	const cand: Candidate[] = ["a", "b", "c", "d", "e"].map((k) => ({
		key: k,
		question: `Q ${k}?`,
		fact: k,
	}));
	const out = differ(cand.slice(0, 4), cand, ["a", "b", "c", "d"]);
	assert.deepEqual(
		out.map((c) => c.key),
		["a", "b", "c", "e"],
	);
	const nothing = differ(cand.slice(0, 2), cand.slice(0, 2), ["a", "b"]);
	assert.deepEqual(
		nothing.map((c) => c.key),
		["b", "a"],
	);
});

test("SUGGEST_TASK tells the model the rules it is checked against", () => {
	assert.match(SUGGEST_TASK, /never add a number/);
	assert.match(SUGGEST_TASK, /keys from the candidates only/);
});

// 2. AI off

test("AI off: the model is never called and 4 questions come back", async () => {
	const { d } = deps();
	const out = await suggestionsFor("u1", none, d);
	assert.equal(out.length, 4);
	assert.equal(new Set(out).size, 4);
	const cands = candidatesFor(month(), TODAY, none).map((c) => c.question);
	assert.ok(out.every((q) => cands.includes(q)));
});

test("AI off: a second call in a row shows a different set", async () => {
	const { d } = deps();
	assert.ok(candidatesFor(month(), TODAY, none).length >= 5);
	const a = await suggestionsFor("u1", none, d);
	const b = await suggestionsFor("u1", none, d);
	assert.notDeepEqual([...a].sort(), [...b].sort());
	const c = await suggestionsFor("u1", none, d);
	assert.notDeepEqual([...b].sort(), [...c].sort());
});

test("AI off with a screen: screen questions lead, and sets still differ", async () => {
	const { d } = deps();
	const a = await suggestionsFor("u1", purchase, d);
	assert.equal(a[0], "How often do I buy at Lidl?");
	assert.equal(a[1], "This one was planned");
	const b = await suggestionsFor("u1", purchase, d);
	assert.notDeepEqual([...a].sort(), [...b].sort());
});

test("no data: no questions and nothing remembered", async () => {
	const { d, remembered } = deps({ load: async () => empty() });
	assert.deepEqual(await suggestionsFor("u1", none, d), []);
	assert.equal(remembered.length, 0);
});

// 3. AI on

test("AI on: valid picks come back with the model's wording, in its order", async () => {
	const cands = candidatesFor(month(), TODAY, none);
	const picks = cands.slice(0, 4).reverse();
	const wording = picks.map((c, i) => ({
		key: c.key,
		question:
			`${c.question.replace(/\?$/, "")}, please? ${"!".repeat(i)}`.trim(),
	}));
	// Only wording without new numbers; keep it simple and distinct.
	const { d } = aiDeps(async () => ({ items: wording }));
	assert.deepEqual(
		await suggestionsFor("u1", none, d),
		wording.map((w) => w.question),
	);
});

test("AI on: the model gets the candidates, the screen and what to avoid", async () => {
	let seen: Record<string, unknown> | null = null;
	const { d } = aiDeps(async (input) => {
		seen = input;
		return null;
	});
	await suggestionsFor("u1", purchase, d);
	const input = seen as unknown as {
		screen: { screen: string; label: string };
		candidates: { key: string; forScreen: boolean }[];
		avoid: string[];
		language: string;
	};
	assert.deepEqual(input.screen, {
		screen: "purchase",
		label: "Lidl · 3 450 Ft",
	});
	assert.equal(input.language, "en");
	assert.deepEqual(input.avoid, []);
	assert.equal(input.candidates[0]?.forScreen, true);
	const second = deps({
		aiOn: async () => true,
		model: async (i) => {
			seen = i;
			return null;
		},
	});
	await suggestionsFor("u1", none, second.d);
	assert.equal((seen as unknown as { screen: unknown }).screen, "none");
});

test("checkedPick drops unknown keys, duplicates, long and number-inventing items and fills from rules", () => {
	const c = candidatesFor(month(), TODAY, none);
	const [c0, c1, c2] = c as [Candidate, Candidate, Candidate];
	const out = checkedPick(
		{
			items: [
				{ key: c0.key, question: "How much did I really spend at Lidl?" },
				{ key: "nope", question: "A question for nothing?" },
				{ key: c0.key, question: "Same key again?" },
				{ key: c1.key, question: `${"Long ".repeat(20)}?` },
				{ key: c2.key, question: "Did I spend 9999 Ft on it?" },
			],
		},
		c,
		[],
		[],
	);
	assert.equal(out.length, 4);
	assert.deepEqual(out[0], {
		key: c0.key,
		question: "How much did I really spend at Lidl?",
	});
	assert.equal(new Set(out.map((o) => o.key)).size, 4);
	assert.ok(!out.some((o) => o.question.includes("9999")));
	assert.ok(!out.some((o) => o.key === "nope"));
	assert.ok(out.slice(1).every((o) => o.question.length <= 80));
	// the rejected c1/c2 may return, but only with their own rule wording
	for (const o of out.slice(1))
		assert.equal(o.question, c.find((x) => x.key === o.key)?.question);
});

test("a number that is in the candidate's own question is allowed", () => {
	const cand: Candidate[] = [1, 2, 3, 4, 5].map((i) => ({
		key: `k${i}`,
		question: `Show last 30 days ${i}?`,
		fact: "f",
	}));
	const out = checkedPick(
		{ items: [{ key: "k1", question: "What happened in my last 30 days?" }] },
		cand,
		[],
		[],
	);
	assert.equal(out[0]?.question, "What happened in my last 30 days?");
});

test("AI on: bad items are dropped and filled from rules to 4 end to end", async () => {
	const c = candidatesFor(month(), TODAY, none);
	const good = { key: (c[0] as Candidate).key, question: "Lidl, how much?" };
	const { d } = aiDeps(async () => ({
		items: [
			good,
			{ key: "made-up", question: "Invented?" },
			{ key: good.key, question: "Duplicate?" },
			{ key: (c[1] as Candidate).key, question: "x".repeat(81) },
			{ key: (c[2] as Candidate).key, question: "Is 777 too much?" },
		],
	}));
	const out = await suggestionsFor("u1", none, d);
	assert.equal(out.length, 4);
	assert.equal(out[0], "Lidl, how much?");
	assert.ok(!out.includes("Invented?"));
	assert.ok(!out.includes("Duplicate?"));
	assert.ok(!out.some((q) => q.length > 80 || q.includes("777")));
	assert.equal(new Set(out).size, 4);
});

test("AI on: the model returning null falls back to rules", async () => {
	const { d } = aiDeps(async () => null);
	const out = await suggestionsFor("u1", none, d);
	const rules = await suggestionsFor("u2", none, deps().d);
	assert.equal(out.length, 4);
	assert.deepEqual(out, rules);
});

test("AI on: the model throwing falls back to rules and does not throw", async () => {
	const { d } = aiDeps(async () => {
		throw new Error("mistral down");
	});
	const out = await suggestionsFor("u1", none, d);
	assert.equal(out.length, 4);
});

test("a failing last/remember does not break suggestions", async () => {
	const { d } = deps({
		last: async () => {
			throw new Error("db");
		},
		remember: async () => {
			throw new Error("db");
		},
	});
	const out = await suggestionsFor("u1", none, d);
	assert.equal(out.length, 4);
});

// 4. never the same set twice

test("AI on: a model repeating the same 4 items gets a different set the second time", async () => {
	const c = candidatesFor(month(), TODAY, none);
	assert.ok(c.length >= 5);
	const items = c
		.slice(0, 4)
		.map((x) => ({ key: x.key, question: x.question }));
	const { d } = aiDeps(async () => ({ items }));
	const a = await suggestionsFor("u1", none, d);
	const b = await suggestionsFor("u1", none, d);
	assert.deepEqual(
		a,
		items.map((i) => i.question),
	);
	assert.equal(b.length, 4);
	assert.notDeepEqual([...a].sort(), [...b].sort());
	assert.ok(b.every((q) => c.some((x) => x.question === q)));
});

test("AI on: the same keys with the same wording on a screen also differ", async () => {
	const c = candidatesFor(month(), TODAY, purchase);
	const items = c
		.slice(0, 4)
		.map((x) => ({ key: x.key, question: x.question }));
	const { d } = aiDeps(async () => ({ items }));
	const a = await suggestionsFor("u1", purchase, d);
	const b = await suggestionsFor("u1", purchase, d);
	assert.notDeepEqual([...a].sort(), [...b].sort());
	assert.ok(b.length === 4 && new Set(b).size === 4);
});

test("AI on: the same keys reworded count as a different set", async () => {
	const c = candidatesFor(month(), TODAY, none);
	let call = 0;
	const { d } = aiDeps(async () => {
		call++;
		return {
			items: c.slice(0, 4).map((x) => ({
				key: x.key,
				question: `${x.question.replace(/\?$/, "")}${call === 1 ? " now" : " again"}?`,
			})),
		};
	});
	const a = await suggestionsFor("u1", none, d);
	const b = await suggestionsFor("u1", none, d);
	assert.notDeepEqual(a, b);
});

test("with fewer than 5 candidates something still changes order or set", async () => {
	const data = month();
	data.rows = data.rows.filter((r) => r.shop === "Lidl");
	const cands = candidatesFor(data, TODAY, none);
	const { d } = deps({ load: async () => data });
	const a = await suggestionsFor("u1", none, d);
	const b = await suggestionsFor("u1", none, d);
	assert.ok(a.length > 0 && a.length <= cands.length);
	if (cands.length <= SUGGESTIONS_MAX && cands.length > 1)
		assert.notDeepEqual(a, b);
});

test("sets are remembered per screen, so another screen is not affected", async () => {
	const { d } = deps();
	const a = await suggestionsFor("u1", none, d);
	await suggestionsFor("u1", purchase, d);
	const again = await suggestionsFor("u1", none, d);
	assert.notDeepEqual([...a].sort(), [...again].sort());
});

// 5. remember and viewingOf

test("remember gets the shown keys and questions per screen", async () => {
	const { d, remembered } = deps();
	const q1 = await suggestionsFor("u1", none, d);
	const q2 = await suggestionsFor("u1", purchase, d);
	assert.equal(remembered.length, 2);
	assert.equal(remembered[0]?.screen, "none");
	assert.deepEqual(remembered[0]?.set.questions, q1);
	assert.equal(remembered[0]?.set.keys.length, 4);
	assert.equal(remembered[1]?.screen, "purchase");
	assert.deepEqual(remembered[1]?.set.questions, q2);
	const all = candidatesFor(month(), TODAY, purchase);
	for (const k of remembered[1]?.set.keys ?? [])
		assert.ok(all.some((c) => c.key === k));
});

test("AI on remembers the model's wording with its keys", async () => {
	const c = candidatesFor(month(), TODAY, none);
	const items = c
		.slice(0, 4)
		.map((x) => ({ key: x.key, question: `My ${x.question}` }));
	const { d, remembered } = aiDeps(async () => ({ items }));
	await suggestionsFor("u1", none, d);
	assert.deepEqual(remembered[0]?.set, {
		keys: items.map((i) => i.key),
		questions: items.map((i) => i.question),
	});
});

test("viewingOf parses a query and rejects an unknown screen", () => {
	assert.deepEqual(
		viewingOf({ screen: "purchase", label: "Lidl · 3 450 Ft" }),
		{
			screen: "purchase",
			label: "Lidl · 3 450 Ft",
		},
	);
	assert.deepEqual(
		viewingOf({ screen: "day", label: "Yesterday", date: "2026-12-09" }),
		{ screen: "day", label: "Yesterday", date: "2026-12-09" },
	);
	assert.equal(viewingOf({ screen: "nonsense", label: "x" }), null);
	assert.equal(viewingOf({ label: "x" }), null);
	assert.equal(viewingOf({ screen: "goals" }), null);
	assert.equal(viewingOf({}), null);
});
