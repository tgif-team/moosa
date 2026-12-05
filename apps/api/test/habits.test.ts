// Habits the AI noticed and the onboarding learning stage (#46). Pure: no
// database, no network.
//   pnpm --filter @moosa/api exec tsx --test test/habits.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Goal } from "@moosa/shared";
import { findFacts, type HabitRow } from "../src/lib/habits/facts";
import {
	guardHabits,
	habitProblem,
	phraseHabits,
} from "../src/lib/habits/phrase";
import { buildSummary } from "../src/lib/import/summary";
import { formatMoney } from "../src/lib/money";
import { numbersIn } from "../src/lib/review/insight";
import {
	buildWindow,
	type RawTransaction,
	scoreInputFor,
} from "../src/lib/review/load";
import { computeDailyReview } from "../src/lib/score/index";
import { addDays } from "../src/lib/score/util";
import { expiredPage, takeLogin } from "../src/routes/bank";

const D = "2026-12-04";
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

// ---------------------------------------------------------------- stage ---

/** `count` grocery purchases spread over the `days` days up to D. */
function spread(days: number, count: number) {
	return Array.from({ length: count }, (_, i) => {
		const day = addDays(D, -(i % days));
		return {
			id: uuid(),
			amount: "1000",
			currency: "HUF",
			merchantRaw: "SPAR",
			merchantName: "Spar",
			category: "groceries",
			occurredAt: new Date(`${day}T11:00:00Z`),
			source: "seed" as const,
			locationType: null,
			dateOnly: false,
			fixedCost: false,
		};
	});
}

const engineStage = (rows: RawTransaction[]) =>
	computeDailyReview(
		scoreInputFor(
			buildWindow(
				{
					transactions: rows,
					events: [],
					workouts: [],
					goals: [],
					reflections: [],
				},
				D,
				D,
			),
			D,
		),
	).stage;

test("day 7 is still learning, day 8 is early, as in the score engine", () => {
	for (const [days, purchases, expected] of [
		[7, 10, "learning"],
		[8, 10, "early"],
		[8, 9, "learning"],
		[27, 27, "early"],
		[28, 28, "full"],
	] as const) {
		const rows = spread(days, purchases);
		const summary = buildSummary(rows);
		assert.equal(summary.learning.daysWithData, days);
		assert.equal(summary.learning.stage, expected, `${days} days`);
		assert.equal(engineStage(rows), expected, `engine, ${days} days`);
	}
});

test("fixed costs don't count as purchases for the stage", () => {
	const rows = spread(10, 10);
	const withBill = [...rows.slice(0, 9), { ...rows[9], fixedCost: true }];
	const summary = buildSummary(withBill as typeof rows);
	assert.equal(summary.learning.purchases, 9);
	assert.equal(summary.learning.stage, "learning");
});

test("a bank's fetched period counts as days with data", () => {
	// Ten purchases on two days, but the bank vouched for eight days.
	const rows = spread(2, 10);
	assert.equal(buildSummary(rows).learning.stage, "learning");
	const covered = buildSummary(rows, [{ from: addDays(D, -7), to: D }]);
	assert.equal(covered.learning.daysWithData, 8);
	assert.equal(covered.learning.stage, "early");
});

// ---------------------------------------------------------------- facts ---

const row = (
	day: string,
	amount: string,
	category: string | null,
	merchantName: string | null,
	over: Partial<HabitRow> = {},
): HabitRow => ({
	amount,
	currency: "HUF",
	merchantRaw: (merchantName ?? "TRANSFER").toUpperCase(),
	merchantName,
	category,
	occurredAt: new Date(`${day}T11:00:00Z`),
	dateOnly: true,
	fixedCost: false,
	...over,
});

/** Six weeks: groceries most days, Wolt every Sunday, rent each month. */
function sixWeeks(): HabitRow[] {
	const rows: HabitRow[] = [];
	for (let i = 0; i < 42; i++) {
		const day = addDays("2026-10-19", i); // a Monday
		const weekday = i % 7;
		if (weekday === 6) rows.push(row(day, "6500", "delivery", "Wolt"));
		if (weekday % 2 === 0) rows.push(row(day, "2400", "groceries", "Lidl"));
	}
	rows.push(
		row("2026-11-01", "180000", "rent", "Landlord Rent", { fixedCost: true }),
	);
	rows.push(
		row("2026-12-01", "180000", "rent", "Landlord Rent", { fixedCost: true }),
	);
	return rows;
}

test("facts need 14 days and 10 purchases", () => {
	const all = sixWeeks();
	assert.deepEqual(findFacts(all.slice(0, 9)), []);
	const twoDays = Array.from({ length: 12 }, (_, i) =>
		row(i < 6 ? "2026-12-01" : "2026-12-02", "1000", "groceries", "Lidl"),
	);
	assert.deepEqual(findFacts(twoDays), []);
	assert.ok(findFacts(all).length > 0);
});

test("facts find the Sunday delivery, the regular shop and the bills", () => {
	const facts = findFacts(sixWeeks());
	const keys = facts.map((f) => f.key);
	assert.ok(keys.includes("weekday:sun:delivery"), keys.join());
	assert.ok(keys.includes("merchant:lidl"), keys.join());
	assert.ok(keys.includes("recurring:bills"), keys.join());
	const sunday = facts.find((f) => f.key === "weekday:sun:delivery");
	assert.equal(sunday?.text, "Sundays are your biggest food delivery day.");
	assert.equal(
		sunday?.evidence,
		"6 of your 6 food delivery purchases were on a Sunday",
	);
	for (const f of facts) {
		assert.ok(f.text.length <= 120 && f.evidence.length <= 80, f.key);
		// The rule wording passes the same guards as the AI's.
		assert.equal(habitProblem(f, f), null, f.key);
	}
});

test("a regular shop's evidence says its real period, not rounded weeks", () => {
	const rows = Array.from({ length: 17 }, (_, i) =>
		row(addDays("2026-11-01", i), "1000", "groceries", "Lidl"),
	);
	const lidl = findFacts(rows).find((f) => f.key === "merchant:lidl");
	assert.equal(lidl?.evidence, "17 purchases in 17 days");
});

test("facts about the user's goals come first", () => {
	const goal: Goal = {
		id: "00000000-0000-4000-9000-000000000001",
		type: "limit",
		originalWords: "less groceries",
		subject: "groceries",
		cap: { amount: "20000", currency: "HUF" },
		period: "week",
	};
	const facts = findFacts(sixWeeks(), [], [goal]);
	assert.equal(facts[0]?.category, "groceries");
});

test("a person paid again and again is not a regular shop", () => {
	const rows = sixWeeks();
	for (let i = 0; i < 6; i++)
		rows.push(row(addDays("2026-10-20", i * 7), "5000", null, "Kiss Anna"));
	assert.ok(!findFacts(rows).some((f) => f.key.includes("kiss")));
});

test("a shop name with a card or account number is never a fact", () => {
	const rows = sixWeeks();
	for (let i = 0; i < 12; i++)
		rows.push(
			row(addDays("2026-10-20", i * 3), "900", "groceries", "SPAR 40011234"),
		);
	const facts = findFacts(rows);
	assert.ok(facts.length > 0);
	assert.ok(!JSON.stringify(facts).includes("40011234"));
});

// --------------------------------------------------------------- guards ---

const fact = findFacts(sixWeeks()).find(
	(f) => f.key === "weekday:sun:delivery",
) as NonNullable<ReturnType<typeof findFacts>[number]>;

test("guards: lengths, second person, time of day, numbers, words", () => {
	const ok = {
		text: "Sunday is when you order food delivery the most.",
		evidence: "6 of your 6 delivery orders were on a Sunday",
	};
	assert.equal(habitProblem(ok, fact), null);
	const bad = (text: string, evidence = ok.evidence) =>
		habitProblem({ text, evidence }, fact);
	assert.equal(bad("x".repeat(121)), "text too long");
	assert.equal(
		habitProblem({ ...ok, evidence: "y".repeat(81) }, fact),
		"evidence too long",
	);
	assert.equal(
		bad("Sundays are the biggest delivery day."),
		"not second person",
	);
	assert.equal(bad("You order dinner in on Sundays."), "time of day: dinner");
	assert.equal(
		bad("Your Sunday evenings mean delivery."),
		"time of day: evenings",
	);
	assert.equal(
		bad("You order in late at night on Sundays."),
		"time of day: night",
	);
	assert.equal(
		bad("You order delivery 8 times a month on Sundays."),
		"number not in the fact: 8",
	);
	assert.equal(bad("Your Sunday delivery habit is bad."), "banned word: bad");
	assert.equal(bad("**You** love Sundays."), "not plain text");
});

test("guards: the AI's words name the fact's own subject, no other weekday", () => {
	const { evidence } = fact;
	const problem = (text: string, f = fact) =>
		habitProblem({ text, evidence: f.evidence }, f);
	assert.equal(
		problem("Saturdays are your biggest food delivery day."),
		"weekday not named",
	);
	assert.equal(
		problem("Sundays and Mondays are your food delivery days."),
		"names another weekday: mon",
	);
	assert.equal(
		problem("Sundays are your biggest groceries day."),
		"category not named",
	);
	const lidl = findFacts(sixWeeks()).find((f) => f.key === "merchant:lidl");
	assert.ok(lidl);
	assert.equal(
		problem("You're a regular at Spar.", lidl),
		"merchant not named",
	);
	assert.equal(problem("You're a regular at Lidl.", lidl), null);
	const bills = findFacts(sixWeeks()).find((f) => f.key === "recurring:bills");
	assert.ok(bills);
	assert.equal(
		problem("Your bills come back every Monday.", bills),
		"names another weekday: mon",
	);
	assert.deepEqual(
		guardHabits(
			{
				items: [
					{
						key: fact.key,
						text: "Saturdays are your biggest food delivery day.",
						evidence,
					},
				],
			},
			[fact],
		),
		[],
	);
});

test("guards keep known facts once, in the AI's order, at most four", () => {
	const facts = findFacts(sixWeeks());
	const items = [
		{ key: "invented", text: "You love Mondays.", evidence: "Always" },
		...facts.map((f) => ({ key: f.key, text: f.text, evidence: f.evidence })),
		{ key: facts[0]?.key ?? "", text: "You again.", evidence: "Again" },
	];
	const out = guardHabits({ items }, facts);
	assert.equal(out.length, Math.min(4, facts.length));
	assert.deepEqual(
		out.map((o) => o.key),
		facts.slice(0, 4).map((f) => f.key),
	);
	// The kind is always the fact's, never the AI's.
	assert.deepEqual(
		out.map((o) => o.kind),
		facts.slice(0, 4).map((f) => f.kind),
	);
});

test("no AI, an error or unusable words fall back to the rule wording", async () => {
	const facts = findFacts(sixWeeks());
	const rules = facts.slice(0, 4).map((f) => f.text);
	for (const ask of [
		async () => null,
		async () => {
			throw new Error("down");
		},
		async () => ({
			items: facts.map((f) => ({
				key: f.key,
				text: "Your evenings are busy.",
				evidence: f.evidence,
			})),
		}),
	]) {
		const out = await phraseHabits(facts, [], ask);
		assert.equal(out.source, "rules");
		assert.deepEqual(
			out.items.map((i) => i.text),
			rules,
		);
	}
});

test("good AI wording is used, with only the facts it was given", async () => {
	const facts = findFacts(sixWeeks());
	let seen: Record<string, unknown> | undefined;
	const out = await phraseHabits(facts, ["less delivery"], async (input) => {
		seen = input;
		return {
			items: facts.slice(0, 3).map((f) => ({
				key: f.key,
				text: `You: ${f.text}`,
				evidence: f.evidence,
			})),
		};
	});
	assert.equal(out.source, "llm");
	assert.equal(out.items.length, 3);
	assert.deepEqual(seen?.goals, ["less delivery"]);
	assert.ok(!JSON.stringify(seen).includes("occurredAt"));
});

test("too little history gives no habits and asks nobody", async () => {
	let asked = false;
	const out = await phraseHabits([], [], async () => {
		asked = true;
		return null;
	});
	assert.deepEqual(out.items, []);
	assert.equal(asked, false);
});

// ------------------------------------------------------- expired login ---

test("the expired login page escapes its link", () => {
	const page = expiredPage(`moosa://bank?error=expired&x="><script>`);
	assert.ok(page.includes("This bank login has expired"));
	assert.ok(page.includes("&amp;x=&quot;&gt;&lt;script&gt;"));
	assert.ok(!page.includes("<script>"));
});

test("a retry claims a login that a failed code exchange freed", async () => {
	const login = {
		state: "s1",
		userId: "u1",
		bank: "OTP Bank",
		country: "HU",
		returnUrl: "moosa://bank",
		expiresAt: new Date(Date.now() + 60_000),
		consumedAt: null,
		connectionId: null,
		imported: 0,
		linked: 0,
		warning: null,
		createdAt: new Date(),
	};
	// The first request still held it at the claim, then gave it back.
	const claims = [undefined, login];
	const turn = await takeLogin(
		async () => claims.shift(),
		async () => login,
		{ pollMs: 1 },
	);
	assert.equal(turn.kind, "claimed");

	// Given back, but too late to use: expired.
	const old = { ...login, expiresAt: new Date(Date.now() - 1000) };
	assert.equal(
		(
			await takeLogin(
				async () => undefined,
				async () => old,
			)
		).kind,
		"expired",
	);
});

test("money in habit text is written like the app: 5 332 Ft, and the guard reads it", () => {
	assert.equal(formatMoney(5332.4, "HUF"), "5 332 Ft");
	assert.equal(formatMoney(27061, "HUF"), "27 061 Ft");
	assert.equal(formatMoney(950, "HUF"), "950 Ft");
	assert.equal(formatMoney(1234567.8, "EUR"), "1 234 567.80 EUR");
	assert.deepEqual(numbersIn("About 5 332 Ft a day, 27 061 Ft, 3 days"), [
		"5332",
		"27061",
		"3",
	]);
	const weekend = findFacts(sixWeeks()).find((f) => f.evidence.includes(" Ft"));
	assert.ok(weekend && !/\d,\d{3}/.test(weekend.evidence), weekend?.evidence);
});
