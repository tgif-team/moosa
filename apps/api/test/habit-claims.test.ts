// "Let the AI read your purchase details" (#46): the purchase list the AI
// gets, the claims code recounts, and both sides of the setting for habits
// and the Pause question. Pure: no database, no network.
//   pnpm --filter @moosa/api exec tsx --test test/habit-claims.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	checkClaim,
	type HabitClaim,
	purchaseList,
	purchasesInput,
	shopName,
} from "../src/lib/habits/claims";
import type { HabitRow } from "../src/lib/habits/facts";
import {
	guardHabits,
	guardPattern,
	type HabitAsker,
	noticeHabits,
} from "../src/lib/habits/phrase";
import { buildPauseQuestion } from "../src/lib/pause/question";
import { addDays } from "../src/lib/score/util";

const row = (
	day: string,
	amount: string,
	category: string | null,
	merchantName: string | null,
	over: Partial<HabitRow> = {},
): HabitRow => ({
	amount,
	currency: "HUF",
	merchantRaw: `${(merchantName ?? "TRANSFER").toUpperCase()} HU12 1177 3016 1111 1018`,
	merchantName,
	category,
	occurredAt: new Date(`${day}T11:00:00Z`),
	dateOnly: true,
	fixedCost: false,
	...over,
});

/**
 * Eight weeks from Monday 5 Oct: Lidl every other day, Wolt every Sunday,
 * Costa coffee on Tuesdays, a friend paid back now and then, rent monthly.
 */
function eightWeeks(): HabitRow[] {
	const rows: HabitRow[] = [];
	for (let i = 0; i < 56; i++) {
		const day = addDays("2026-10-05", i);
		const weekday = i % 7;
		if (weekday === 6) rows.push(row(day, "6500", "delivery", "Wolt"));
		if (weekday === 1) rows.push(row(day, "1290", "coffee", "Costa Coffee"));
		if (i % 2 === 0) rows.push(row(day, "2400", "groceries", "Lidl"));
		if (i % 10 === 3) rows.push(row(day, "5000", null, "Kiss Anna"));
	}
	rows.push(row("2026-11-01", "180000", "rent", "Rent", { fixedCost: true }));
	rows.push(row("2026-11-03", "12", "coffee", "Card 4111111111111111"));
	return rows;
}

const list = purchaseList(eightWeeks()) as NonNullable<
	ReturnType<typeof purchaseList>
>;
const claim = (over: Partial<HabitClaim> = {}): HabitClaim => ({
	match: { merchant: "Wolt", category: null, weekday: "sun" },
	among: { merchant: "Wolt", category: null, weekday: null },
	days: 56,
	count: 8,
	outOf: 8,
	...over,
});

// ------------------------------------------------------- purchase list ---

test("the AI's list: newest first, dates only, no statement text, no people", () => {
	assert.equal(list.currency, "HUF");
	assert.equal(list.newest, "2026-11-29");
	assert.equal(list.oldest, "2026-10-05");
	const dates = list.lines.map((l) => l.date);
	assert.deepEqual(dates, [...dates].sort().reverse());
	const sent = JSON.stringify(purchasesInput(list));
	assert.ok(!sent.includes("Kiss Anna"), "a person's name");
	assert.ok(!sent.includes("HU12"), "account number from the raw text");
	assert.ok(!sent.includes("4111"), "card number in a name");
	assert.ok(!sent.includes("T11:00"), "time of day");
	const rent = list.lines.find((l) => l.category === "rent");
	assert.equal(rent?.fixed, true);
	assert.equal(rent?.amount, 180000);
	assert.equal(list.lines.find((l) => l.merchant === "Wolt")?.weekday, "sun");
});

test("the AI's list keeps the main currency and at most 400 purchases", () => {
	const many = Array.from({ length: 450 }, (_, i) =>
		row(addDays("2026-12-01", -Math.floor(i / 3)), "1000", "groceries", "Lidl"),
	);
	many.push(
		row("2026-12-02", "5", "coffee", "Costa Coffee", { currency: "EUR" }),
	);
	const big = purchaseList(many);
	assert.equal(big?.lines.length, 400);
	assert.equal(big?.currency, "HUF");
	assert.equal(big?.newest, "2026-12-01");
	assert.equal(purchaseList([]), null);
});

// -------------------------------------------------------------- claims ---

test("a claim that holds is recounted and gets code-written evidence", () => {
	const share = checkClaim(claim(), list);
	assert.ok(share.ok, share.ok ? "" : share.why);
	assert.equal(share.claim.key, "ai:wolt:-:sun");
	assert.equal(share.claim.kind, "weekday");
	assert.equal(
		share.claim.evidence,
		"8 of your 8 purchases at Wolt were on a Sunday",
	);

	// Off by one is a slip, not a wrong claim; the recount is what's shown.
	const coffee = checkClaim(
		claim({
			match: { merchant: "Costa Coffee", category: "coffee", weekday: "tue" },
			among: { merchant: null, category: "coffee", weekday: null },
			count: 7,
			outOf: 10,
		}),
		list,
	);
	assert.ok(coffee.ok, coffee.ok ? "" : coffee.why);
	assert.equal(
		coffee.claim.evidence,
		"8 of your 9 coffee purchases were at Costa Coffee on a Tuesday",
	);

	const count = checkClaim(
		claim({
			match: { merchant: "Lidl", category: null, weekday: null },
			among: null,
			days: 28,
			count: 14,
			outOf: null,
		}),
		list,
	);
	assert.ok(count.ok, count.ok ? "" : count.why);
	assert.equal(
		count.claim.evidence,
		"14 purchases at Lidl in the last 4 weeks",
	);
	assert.deepEqual(count.claim.numbers, ["14", "28", "4"]);
});

test("a plain count says its real period, never a rounded week", () => {
	const ten = checkClaim(
		claim({
			match: { merchant: "Lidl", category: null, weekday: null },
			among: null,
			days: 10,
			count: 5,
			outOf: null,
		}),
		list,
	);
	assert.ok(ten.ok, ten.ok ? "" : ten.why);
	assert.equal(ten.claim.evidence, "5 purchases at Lidl in the last 10 days");
	assert.ok(!ten.claim.numbers.includes("1"));
});

test("a claim that doesn't hold is dropped", () => {
	const why = (over: Partial<HabitClaim>) => {
		const r = checkClaim(claim(over), list);
		return r.ok ? "held" : r.why;
	};
	assert.equal(why({ count: 12 }), "count is 8, not 12");
	assert.equal(why({ outOf: 20 }), "outOf is 8, not 20");
	assert.equal(
		why({
			match: { merchant: "Wolt", category: null, weekday: "mon" },
			count: 0,
		}),
		"too few",
	);
	// Lidl on Mondays: true, but one day in seven is no pattern.
	assert.equal(
		why({
			match: { merchant: "Lidl", category: null, weekday: "mon" },
			among: { merchant: "Lidl", category: null, weekday: null },
			count: 4,
			outOf: 28,
		}),
		"too small a share",
	);
	assert.equal(
		why({ match: { merchant: "Kiss Anna", category: null, weekday: null } }),
		"unknown merchant: Kiss Anna",
	);
	assert.equal(
		why({ match: { merchant: null, category: "casino", weekday: null } }),
		"unknown category: casino",
	);
	assert.equal(
		why({ among: { merchant: "Lidl", category: null, weekday: null } }),
		"among is not wider than match",
	);
	assert.equal(
		why({ among: { merchant: "Wolt", category: null, weekday: "sun" } }),
		"among is the same as match",
	);
	assert.equal(
		why({ match: { merchant: null, category: null, weekday: null } }),
		"matches everything",
	);
	assert.equal(why({ days: 3 }), "period out of range: 3");
	assert.equal(why({ days: 500 }), "period out of range: 500");
});

test("a malformed claim is dropped", () => {
	for (const bad of [
		null,
		"Wolt on Sundays",
		{},
		{ ...claim(), count: "8" },
		{ ...claim(), match: { merchant: "Wolt", weekday: "sunday" } },
		{ ...claim(), days: undefined },
	])
		assert.deepEqual(checkClaim(bad, list), { ok: false, why: "malformed" });
});

test("a pattern's words must say its claim, with verified numbers only", () => {
	const item = (text: string) => ({
		key: "new",
		text,
		evidence: "",
		claim: claim(),
	});
	assert.deepEqual(guardPattern(item("Sunday is your Wolt day."), list), {
		key: "ai:wolt:-:sun",
		kind: "weekday",
		text: "Sunday is your Wolt day.",
		evidence: "8 of your 8 purchases at Wolt were on a Sunday",
	});
	assert.equal(guardPattern(item("You love Wolt."), list), null);
	assert.equal(
		guardPattern(item("Sunday and Monday are your Wolt days."), list),
		null,
	);
	assert.equal(guardPattern(item("Your Sundays mean delivery."), list), null);
	assert.equal(
		guardPattern(item("You order Wolt 9 times on Sundays."), list),
		null,
	);
	assert.equal(
		guardPattern(item("Your Sunday evenings mean Wolt."), list),
		null,
	);
	assert.ok(
		guardPattern(item("All 8 of your Wolt orders were on a Sunday."), list),
	);
	assert.equal(
		guardPattern({ ...item("Sunday is your Wolt day."), claim: null }, list),
		null,
	);
});

test("a pattern's quantifiers must be what the recount says", () => {
	const item = (text: string, over: Partial<HabitClaim> = {}) => ({
		key: "new",
		text,
		evidence: "",
		claim: claim(over),
	});
	for (const text of [
		"You always order Wolt on Sundays.",
		"Every Sunday is your Wolt day.",
		"Each Sunday means Wolt for you.",
		"Sunday is usually your Wolt day.",
		"Sunday is the only day you order Wolt.",
		"You never order Wolt except on Sundays.",
	])
		assert.equal(guardPattern(item(text), list), null, text);
	// 8 of 8: "all" and "most" hold.
	assert.ok(
		guardPattern(item("Most of your Wolt orders are on a Sunday."), list),
	);
	// 8 of 9 coffee purchases: "most" holds, "all" doesn't.
	const costa = {
		match: { merchant: "Costa Coffee", category: "coffee", weekday: "tue" },
		among: { merchant: null, category: "coffee", weekday: null },
		count: 8,
		outOf: 9,
	} as const;
	assert.ok(
		guardPattern(
			item("Most of your coffee is from Costa Coffee on a Tuesday.", costa),
			list,
		),
	);
	assert.equal(
		guardPattern(
			item("All your coffee is from Costa Coffee on a Tuesday.", costa),
			list,
		),
		null,
	);
	// A plain count is no share at all.
	assert.equal(
		guardPattern(
			item("You mostly shop at Lidl.", {
				match: { merchant: "Lidl", category: null, weekday: null },
				among: null,
				days: 28,
				count: 14,
				outOf: null,
			}),
			list,
		),
		null,
	);
});

test("patterns: at most two, never one already answered, never without the list", () => {
	const pattern = (
		merchant: string,
		weekday: HabitClaim["match"]["weekday"],
		text: string,
	) => ({
		key: "new",
		text,
		evidence: "",
		claim: claim({
			match: { merchant, category: null, weekday },
			among: { merchant, category: null, weekday: null },
			count: 8,
			outOf: 8,
		}),
	});
	const items = [
		pattern("Wolt", "sun", "Sunday is your Wolt day."),
		pattern("Costa Coffee", "tue", "Tuesday is your Costa Coffee day."),
		pattern("Wolt", "sun", "Sundays mean Wolt for you."),
	];
	const out = guardHabits({ items }, [], list);
	assert.deepEqual(
		out.map((o) => o.key),
		["ai:wolt:-:sun", "ai:costa coffee:-:tue"],
	);
	assert.deepEqual(
		guardHabits({ items }, [], list, new Set(["ai:wolt:-:sun"])).map(
			(o) => o.key,
		),
		["ai:costa coffee:-:tue"],
	);
	assert.deepEqual(guardHabits({ items }, [], null), []);
});

// -------------------------------------------------------- the setting ---

test("setting off: rule facts with rule wording, and the AI is not asked", async () => {
	let asked = 0;
	const ask: HabitAsker = async () => {
		asked++;
		return null;
	};
	const off = await noticeHabits(eightWeeks(), [], [], { ai: false, ask });
	assert.equal(asked, 0);
	assert.equal(off.source, "rules");
	assert.ok(off.items.length > 0);
	assert.ok(off.items.every((h) => !h.key.startsWith("ai:")));
	const rules = await noticeHabits(eightWeeks(), [], [], {
		ai: true,
		ask: async () => null,
	});
	assert.deepEqual(off.items, rules.items, "same as the AI's fallback");
});

test("setting on: the AI gets facts and purchases, and checked patterns are kept", async () => {
	let seen: Record<string, unknown> | undefined;
	const on = await noticeHabits(eightWeeks(), [], [], {
		ai: true,
		ask: async (input) => {
			seen = input;
			const facts = input.facts as {
				key: string;
				text: string;
				evidence: string;
			}[];
			return {
				items: [
					{
						key: "new",
						text: "Tuesday is your Costa Coffee day.",
						evidence: "",
						claim: claim({
							match: {
								merchant: "Costa Coffee",
								category: null,
								weekday: "tue",
							},
							among: {
								merchant: "Costa Coffee",
								category: null,
								weekday: null,
							},
							count: 8,
							outOf: 8,
						}),
					},
					// Doesn't hold: Wolt is never on a Friday.
					{
						key: "new",
						text: "Friday is your Wolt day.",
						evidence: "",
						claim: claim({
							match: { merchant: "Wolt", category: null, weekday: "fri" },
						}),
					},
					...facts.slice(0, 2).map((f) => ({ ...f, claim: null })),
				],
			};
		},
	});
	assert.equal(on.source, "llm");
	assert.deepEqual(on.items.map((h) => h.text).slice(0, 1), [
		"Tuesday is your Costa Coffee day.",
	]);
	assert.equal(
		on.items[0]?.evidence,
		"8 of your 8 purchases at Costa Coffee were on a Tuesday",
	);
	assert.ok(!on.items.some((h) => h.text.includes("Friday")));
	assert.equal(on.items.length, 3);
	const purchases = seen?.purchases as { rows: unknown[][]; columns: string[] };
	assert.deepEqual(purchases.columns, [
		"date",
		"weekday",
		"merchant",
		"category",
		"amount",
		"fixed",
	]);
	assert.equal(purchases.rows.length, list.lines.length);
	assert.ok(Array.isArray(seen?.facts));
});

test("too little history: nothing, and the AI is not asked even when on", async () => {
	let asked = 0;
	const out = await noticeHabits(eightWeeks().slice(0, 5), [], [], {
		ai: true,
		ask: async () => {
			asked++;
			return null;
		},
	});
	assert.deepEqual(out.items, []);
	assert.equal(asked, 0);
});

test("Pause with the setting off: the rules' question, the AI not asked", async () => {
	let asked = 0;
	const q = await buildPauseQuestion(
		{
			site: "wolt.com",
			itemNames: ["Burger menu"],
			pageTitle: "Checkout",
			total: { amount: "4500", currency: "HUF" },
			goals: [],
			history: [],
			knownHabits: ["Sundays are your biggest food delivery day."],
		},
		{
			ai: false,
			llm: async () => {
				asked++;
				return { alignment: "neutral", question: "Is this one for now?" };
			},
		},
	);
	assert.equal(asked, 0);
	assert.equal(q.source, "rules");
});

test("shopName names a known brand by its brand and skips dont_remember", () => {
	const r = row("2026-12-01", "10", "transport", "Uber Payments Bv", {
		merchantRaw: "Uber Payments BV",
	});
	assert.equal(shopName(r), "Uber");
	assert.equal(shopName({ ...r, category: "dont_remember" }), null);
});
