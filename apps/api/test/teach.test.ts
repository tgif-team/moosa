// "What was this?" cards (#235): the pure answers, guess and model state.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { CounterpartyLabel, Goal } from "@moosa/shared";
import { goalOptionId } from "@moosa/shared";
import {
	buildOptions,
	choicesFor,
	fileWords,
	goalLabel,
	modelGuess,
	modelState,
	optionLabel,
	type Payment,
	ruleGuess,
	subjectOf,
} from "../src/lib/money/teach";

const DAY = 86_400_000;
const T0 = Date.parse("2026-10-01T10:00:00Z");
const pay = (dayOffset: number, amount = "100000"): Payment => ({
	amount,
	currency: "HUF",
	occurredAt: new Date(T0 + dayOffset * DAY),
});

const goal = (id: string, words: string): Goal => ({
	id,
	type: "swap",
	originalWords: words,
	situation: "on gym days",
	avoid: "fast food",
	prefer: "groceries",
});
const G1 = goal("g1", "Get fitter");

test("subjectOf tells people from shops", () => {
	assert.equal(subjectOf("Kovács Anna"), "person");
	assert.equal(subjectOf("Tesco"), "shop");
	assert.equal(subjectOf("Burger King Kft"), "shop");
});

test("choicesFor depends on direction and subject", () => {
	assert.ok(choicesFor("in", "person").includes("paid_back"));
	assert.ok(choicesFor("in", "shop").includes("salary"));
	assert.ok(choicesFor("out", "person").includes("rent"));
	assert.ok(choicesFor("out", "shop").includes("groceries"));
	assert.ok(!choicesFor("out", "shop").includes("rent"));
});

test("optionLabel words answers per direction and subject, and goals", () => {
	assert.equal(optionLabel("rent", "out", "person"), "Rent or bills");
	assert.equal(
		optionLabel(goalOptionId("g1"), "out", "shop", [G1]),
		"Toward “Get fitter”",
	);
	assert.equal(
		optionLabel(goalOptionId("zz"), "out", "shop", [G1]),
		"Toward a goal",
	);
	assert.ok(optionLabel("salary", "in", "person").length > 0);
});

test("goalLabel truncates long goal words to 28 chars with an ellipsis", () => {
	const long = goal("g2", "I want to get much much fitter this whole year");
	const label = goalLabel(long);
	assert.match(label, /…”$/);
	assert.equal(label, `Toward “${long.originalWords.slice(0, 27).trimEnd()}…”`);
	const exact = goal("g3", "a".repeat(28));
	assert.equal(goalLabel(exact), `Toward “${"a".repeat(28)}”`);
	assert.equal(goalLabel(goal("g4", "  Get   fitter ")), "Toward “Get fitter”");
});

test("ruleGuess: same amount about monthly to a person is rent", () => {
	const g = ruleGuess({
		direction: "out",
		subject: "person",
		payments: [pay(0), pay(30), pay(60, "103000")],
	});
	assert.equal(g?.id, "rent");
});

test("ruleGuess: no rent when amounts differ, gaps are off, one payment or a shop", () => {
	const base = { direction: "out", subject: "person" } as const;
	assert.equal(
		ruleGuess({ ...base, payments: [pay(0), pay(30, "150000")] }),
		null,
	);
	assert.equal(ruleGuess({ ...base, payments: [pay(0), pay(14)] }), null);
	assert.equal(ruleGuess({ ...base, payments: [pay(0), pay(60)] }), null);
	assert.equal(ruleGuess({ ...base, payments: [pay(0)] }), null);
	assert.equal(
		ruleGuess({
			direction: "out",
			subject: "shop",
			payments: [pay(0), pay(30)],
		}),
		null,
	);
});

test("ruleGuess: money in after paying that person within 30 days is paid back", () => {
	const g = ruleGuess({
		direction: "in",
		subject: "person",
		payments: [pay(10)],
		paidThem: [pay(0)],
	});
	assert.equal(g?.id, "paid_back");
	assert.equal(
		ruleGuess({
			direction: "in",
			subject: "person",
			payments: [pay(45)],
			paidThem: [pay(0)],
		}),
		null,
	);
	// Paid them after the money came in: not a pay back.
	assert.equal(
		ruleGuess({
			direction: "in",
			subject: "person",
			payments: [pay(0)],
			paidThem: [pay(5)],
		}),
		null,
	);
	assert.equal(
		ruleGuess({ direction: "in", subject: "person", payments: [pay(10)] }),
		null,
	);
});

const shop = { direction: "out", subject: "shop" } as const;

test("buildOptions: AI category is the guess when >= 0.5, else none", () => {
	const sure = buildOptions({
		...shop,
		goals: [],
		guessed: { categories: { coffee: 0.8, bars: 0.1 }, goals: {} },
		rule: null,
	});
	assert.equal(sure.guess?.id, "coffee");
	assert.equal(sure.options[0]?.id, "coffee");
	const unsure = buildOptions({
		...shop,
		goals: [],
		guessed: { categories: { coffee: 0.4, bars: 0.3 }, goals: {} },
		rule: null,
	});
	assert.equal(unsure.guess, null);
	assert.equal(unsure.options[0]?.id, "coffee");
	assert.equal(unsure.options[1]?.id, "bars");
});

test("buildOptions: a rule guess beats the AI", () => {
	const r = buildOptions({
		direction: "out",
		subject: "person",
		goals: [],
		guessed: { categories: { restaurant: 0.9 }, goals: {} },
		rule: { id: "rent", reason: "Same amount every month" },
	});
	assert.equal(r.guess?.id, "rent");
	assert.equal(r.options[0]?.id, "rent");
});

test("buildOptions: a rule guess outside the pool is still offered first", () => {
	const r = buildOptions({
		...shop,
		goals: [],
		guessed: null,
		rule: { id: "saved", reason: "The same amount every month" },
	});
	assert.equal(r.guess?.id, "saved");
	assert.equal(r.options[0]?.id, "saved");
	assert.equal(r.options[0]?.label, "Saved / invested");
});

test("buildOptions: goal option shown at >= 0.5, pre-selected at >= 0.7", () => {
	const guessed = (p: number) => ({
		categories: { fitness: 0.9 },
		goals: { g1: p },
	});
	const low = buildOptions({
		...shop,
		goals: [G1],
		guessed: guessed(0.4),
		rule: null,
	});
	assert.ok(
		![...low.options, ...low.more].some((o) => o.id === goalOptionId("g1")),
	);
	const mid = buildOptions({
		...shop,
		goals: [G1],
		guessed: guessed(0.6),
		rule: null,
	});
	assert.equal(mid.guess?.id, "fitness");
	assert.ok(mid.options.some((o) => o.id === goalOptionId("g1")));
	const high = buildOptions({
		...shop,
		goals: [G1],
		guessed: guessed(0.75),
		rule: null,
	});
	assert.equal(high.guess?.id, goalOptionId("g1"));
	assert.equal(high.options[0]?.id, goalOptionId("g1"));
	// A goal that isn't the user's is ignored.
	const alien = buildOptions({
		...shop,
		goals: [],
		guessed: guessed(0.9),
		rule: null,
	});
	assert.equal(alien.guess?.id, "fitness");
});

test("buildOptions: at most 4 options, the rest in more", () => {
	const r = buildOptions({ ...shop, goals: [], guessed: null, rule: null });
	assert.equal(r.options.length, 4);
	assert.equal(
		r.options.length + r.more.length,
		choicesFor("out", "shop").length,
	);
	assert.equal(r.guess, null);
});

test("buildOptions: a saved answer comes first and the guess is null", () => {
	const saved: CounterpartyLabel = {
		direction: "out",
		category: "bars",
		note: null,
		goalId: null,
	};
	const r = buildOptions({
		...shop,
		goals: [],
		guessed: { categories: { coffee: 0.9 }, goals: {} },
		rule: null,
		saved,
	});
	assert.equal(r.options[0]?.id, "bars");
	assert.equal(r.guess, null);
	const g = buildOptions({
		...shop,
		goals: [G1],
		guessed: null,
		rule: null,
		saved: { ...saved, category: "fitness", goalId: "g1" },
	});
	assert.equal(g.options[0]?.id, goalOptionId("g1"));
	assert.equal(g.guess, null);
});

test("buildOptions: without a guess the order follows usual, then the pool", () => {
	const r = buildOptions({
		...shop,
		goals: [],
		guessed: null,
		rule: null,
		usual: ["bars", "nonsense", "transport"],
	});
	assert.deepEqual(
		r.options.map((o) => o.id),
		["bars", "transport", "shopping", "groceries"],
	);
	assert.equal(r.guess, null);
});

const NAME = "Kovács Anna";
test("modelState never contains a person's name", () => {
	for (const direction of ["out", "in"] as const) {
		const s = modelState({
			direction,
			subject: "person",
			name: NAME,
			payments: [pay(0), pay(30)],
			goals: [G1],
		});
		const json = JSON.stringify(s);
		assert.ok(!json.includes("Kovács") && !json.includes("Anna"), direction);
		assert.ok(!("goals" in s));
	}
	const inShop = modelState({
		direction: "in",
		subject: "shop",
		name: "Acme Zrt",
		payments: [pay(0)],
		goals: [G1],
	});
	assert.ok(!("goals" in inShop));
	assert.ok(JSON.stringify(inShop).includes("Acme Zrt"));
});

test("modelState for a shop has the name, and goals only for money out", () => {
	const s = modelState({
		direction: "out",
		subject: "shop",
		name: "Decathlon",
		payments: [pay(0, "-5000")],
		goals: [G1],
	});
	assert.ok(JSON.stringify(s).includes("Decathlon"));
	assert.deepEqual((s as { goals?: string[] }).goals, ["Get fitter"]);
	assert.equal(s.typicalAmount, 5000);
	assert.equal(s.payments, 1);
});

test("modelGuess and fileWords are null with the AI setting off", async () => {
	const deps = {
		aiOn: async () => false,
		decide: (async () => {
			throw new Error("must not be called");
		}) as never,
	};
	assert.equal(
		await modelGuess(
			"u",
			"k",
			{
				direction: "out",
				subject: "shop",
				name: "Tesco",
				payments: [pay(0)],
				goals: [],
			},
			deps,
		),
		null,
	);
	assert.equal(
		await fileWords(
			"u",
			{
				direction: "out",
				subject: "shop",
				name: "Tesco",
				note: "food",
				goals: [],
			},
			deps,
		),
		null,
	);
});
