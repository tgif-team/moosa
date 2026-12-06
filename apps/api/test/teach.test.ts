// "What was this?" cards (#235): the pure answers, guess and model state.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import type { CounterpartyLabel, Goal } from "@moosa/shared";
import { goalOptionId } from "@moosa/shared";
import type { Payment } from "../src/lib/money/teach";

process.env.DATABASE_URL ??=
	"postgres://postgres:postgres@localhost:5433/moosa";
const { db, eq, moneyIn, sql, transactions, user } = await import("@moosa/db");
const {
	buildOptions,
	choicesFor,
	fileWords,
	goalLabel,
	modelGuess,
	modelState,
	optionLabel,
	ruleGuess,
	subjectOf,
	teachAsksFor,
	teachOne,
} = await import("../src/lib/money/teach");

const online = await db.execute(sql`select 1`).then(
	() => true,
	() => false,
);
const skip = online ? false : "local database not running (pnpm db:up)";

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
	assert.equal(subjectOf("Transfer to Kovács Anna"), "person");
	assert.equal(
		subjectOf("Marci", {
			category: null,
			confidence: 0,
			name: null,
			kind: null,
			person: true,
		}),
		"person",
	);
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

const ME = `test-teach-hint-${randomUUID()}`;
const aiOff = { aiOn: async () => false };

const uber = (occurredAt: Date) => ({
	userId: ME,
	amount: "4671.00",
	currency: "HUF",
	merchantRaw: "UBER TRIP",
	merchantName: "Uber",
	category: "transport",
	occurredAt,
	source: "bank" as const,
});

const paidIn = (
	payerName: string,
	payerKey: string,
	amount: string,
	occurredAt: Date,
) => {
	const id = randomUUID();
	return {
		id,
		userId: ME,
		refHash: `ref-${id}`,
		amount,
		currency: "HUF",
		payerName,
		payerKey,
		category: null,
		occurredAt,
	};
};

before(async () => {
	if (!online) return;
	await db
		.insert(user)
		.values({ id: ME, name: "Teach hint test", email: `${ME}@example.test` });
});

beforeEach(async () => {
	if (!online) return;
	await db.delete(transactions).where(eq(transactions.userId, ME));
	await db.delete(moneyIn).where(eq(moneyIn.userId, ME));
});

after(async () => {
	if (online) await db.delete(user).where(eq(user.id, ME));
	await (db.$client as { end: () => Promise<void> }).end();
});

test("money in from a payer with a split offer asks with the hint, others without", {
	skip,
}, async () => {
	await db.insert(transactions).values(uber(new Date("2026-11-13T12:00:00Z")));
	await db
		.insert(moneyIn)
		.values([
			paidIn(
				"Kovacs Anna",
				"kovacsanna",
				"2335.00",
				new Date("2026-11-14T12:00:00Z"),
			),
			paidIn(
				"Nagy Bela",
				"nagybela",
				"99999.00",
				new Date("2026-11-15T12:00:00Z"),
			),
		]);
	const asks = await teachAsksFor(ME, new Date("2026-11-20T12:00:00Z"), aiOff);
	assert.equal(
		asks.find((a) => a.key === "kovacsanna")?.hint,
		"Paid back for Friday's Uber?",
	);
	assert.equal(asks.find((a) => a.key === "nagybela")?.hint, null);
});

test("one payer's card carries the hint; the shop's card does not", {
	skip,
}, async () => {
	const day = 86_400_000;
	await db.insert(transactions).values(uber(new Date(Date.now() - 2 * day)));
	await db
		.insert(moneyIn)
		.values(
			paidIn(
				"Kovacs Anna",
				"kovacsanna",
				"2335.00",
				new Date(Date.now() - day),
			),
		);
	assert.match(
		(await teachOne(ME, "kovacsanna", "in", aiOff))?.hint ?? "",
		/^Paid back for \w+day's Uber\?$/,
	);
	assert.equal((await teachOne(ME, "uber", "out", aiOff))?.hint, null);
});
