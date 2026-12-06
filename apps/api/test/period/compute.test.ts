import assert from "node:assert/strict";
import { test } from "node:test";
import {
	type PeriodUsual,
	type PurchaseContextKind,
	periodSummarySchema,
} from "@moosa/shared";
import { rangeWords } from "../../src/lib/moosa/lookup";
import {
	type ComputeInput,
	computePeriod,
	type DayContext,
	type PeriodIn,
	type PeriodTx,
	whyLines,
} from "../../src/lib/period/compute";
import { addDays } from "../../src/lib/score/util";

// A week, Monday 30 November to Sunday 6 December 2026, "today" being the 6th.
const FROM = "2026-11-30";
const TO = "2026-12-06";
const at = (date: string, time = "12:00") =>
	new Date(`${date}T${time}:00+01:00`);

let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const tx = (
	date: string,
	amount: number,
	over: Partial<PeriodTx> = {},
): PeriodTx => ({
	id: uid(),
	amount,
	currency: "HUF",
	title: "Shop",
	category: "groceries",
	occurredAt: at(date, over.time ?? "12:00"),
	date,
	time: "12:00",
	fixed: false,
	person: false,
	key: "shop",
	...over,
});

const inc = (
	date: string,
	amount: number,
	category: string | null,
	over: Partial<PeriodIn> = {},
): PeriodIn => ({
	id: uid(),
	amount,
	currency: "HUF",
	payer: "Payer",
	key: "payer",
	nameKey: String(over.payer ?? "Payer")
		.toLowerCase()
		.replace(/[^a-z0-9]/g, ""),
	category,
	occurredAt: at(date, over.time ?? "10:00"),
	date,
	time: "10:00",
	person: false,
	...over,
});

/** `weeks` earlier weeks, each Monday holding these category totals. */
const history = (cats: Record<string, number>, weeks = 8): PeriodTx[] => {
	const out: PeriodTx[] = [];
	for (let k = 1; k <= weeks; k++)
		for (const [category, amount] of Object.entries(cats))
			out.push(tx(addDays(FROM, -7 * k), amount, { category }));
	return out;
};

const base = (over: Partial<ComputeInput> = {}): ComputeInput => ({
	from: FROM,
	to: TO,
	through: TO,
	unit: "week",
	dataStart: "2026-09-01",
	txs: [],
	ins: [],
	said: new Map(),
	looks: new Map(),
	days: new Map(),
	...over,
});

const heavy = (date: string, over: Partial<DayContext> = {}): DayContext => ({
	date,
	heavy: true,
	deadline: false,
	line: "A long day",
	...over,
});
const light = (date: string): DayContext => ({
	date,
	heavy: false,
	deadline: false,
	line: null,
});

const run = (over: Partial<ComputeInput>) => {
	const s = computePeriod(base(over));
	periodSummarySchema.parse(s);
	return s;
};

test("everyday spending and fixed costs are counted apart", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 2000),
			tx("2026-12-02", 500, { category: "coffee" }),
			tx("2026-12-01", 100000, { category: "rent", fixed: true }),
			tx("2026-12-01", 50000, {
				category: "rent",
				fixed: true,
				person: true,
				key: "landlord",
			}),
		],
	});
	assert.equal(s.spent.amount, "2500.00");
	assert.equal(
		s.fixed.amount,
		"100000.00",
		"rent to a person is not a bill here",
	);
	assert.equal(s.purchases, 2);
	assert.deepEqual(
		s.categories.map((c) => c.category),
		["groceries", "coffee"],
	);
	assert.equal(s.currency, "HUF");
	assert.equal(s.ask, `Explain ${rangeWords(FROM, TO)}`);
	assert.equal(s.ask, "Explain 30 November – 6 December");
	assert.equal(s.label, "30 November – 6 December");
});

test("the usual is eight comparable weeks when there are enough", () => {
	const s = run({
		txs: [
			...history({ groceries: 2000, coffee: 500 }),
			tx("2026-12-01", 2000),
			tx("2026-12-02", 2500, { category: "coffee" }),
		],
	});
	assert.ok(s.usual);
	assert.equal(s.usual.basis, "periods");
	assert.equal(s.usual.samples, 8);
	assert.equal(s.usual.against, "your last 8 weeks");
	assert.equal(s.usual.range.median.amount, "2500.00");
	assert.equal(s.delta?.amount, "2000.00");
	assert.equal(s.delta?.sign, "up");
});

test("delta is up, same or down against the median", () => {
	const h = history({ groceries: 2000 });
	const delta = (spent: number) =>
		run({ txs: [...h, tx("2026-12-01", spent)] }).delta;
	assert.deepEqual(delta(3500), {
		amount: "1500.00",
		currency: "HUF",
		sign: "up",
	});
	assert.deepEqual(delta(2000), {
		amount: "0.00",
		currency: "HUF",
		sign: "same",
	});
	assert.deepEqual(delta(1000), {
		amount: "1000.00",
		currency: "HUF",
		sign: "down",
	});
});

test("a category is above, within or below its usual range", () => {
	const s = run({
		txs: [
			...history({ groceries: 2000, coffee: 500, restaurant: 3000 }),
			tx("2026-12-01", 2000),
			tx("2026-12-02", 2500, { category: "coffee" }),
			tx("2026-12-03", 500, { category: "restaurant" }),
		],
	});
	const by = Object.fromEntries(s.categories.map((c) => [c.category, c]));
	assert.equal(by.coffee?.status, "above");
	assert.equal(by.groceries?.status, "within");
	assert.equal(by.restaurant?.status, "below");
	assert.equal(by.coffee?.usual?.high.amount, "500.00");
	assert.equal(by.coffee?.label, "Coffee");
	assert.equal(by.coffee?.count, 1);
	// Biggest first, shares of everyday spending.
	assert.deepEqual(
		s.categories.map((c) => c.category),
		["coffee", "groceries", "restaurant"],
	);
	assert.equal(by.coffee?.share, 0.5);
});

test("a category with no history is new, not above", () => {
	const s = run({
		txs: [
			...history({ groceries: 2000 }),
			tx("2026-12-01", 1000, { category: "transport" }),
		],
	});
	const t = s.categories.find((c) => c.category === "transport");
	assert.equal(t?.status, "new");
	assert.equal(t?.usual?.median.amount, "0.00");
});

test("stretches with no spending at all are a data gap, not a usual of nothing", () => {
	const s = run({
		dataStart: "2025-01-01",
		txs: [tx("2026-12-01", 1000, { category: "transport" })],
	});
	assert.equal(s.usual, null);
	assert.equal(s.categories[0]?.status, null);
});

test("too few comparable stretches fall back to scaled weeks", () => {
	// Only the 1st of November on: one comparable month, but four whole weeks.
	const s = run({
		from: "2026-12-01",
		to: "2026-12-31",
		through: "2026-12-06",
		unit: "month",
		dataStart: "2026-11-01",
		txs: [
			tx("2026-11-24", 700),
			tx("2026-11-17", 700),
			tx("2026-11-10", 700),
			tx("2026-11-03", 700),
			tx("2026-12-02", 1200),
		],
	});
	assert.ok(s.usual);
	assert.equal(s.usual.basis, "weeks");
	assert.equal(s.usual.samples, 4);
	assert.equal(s.usual.against, "your last 4 weeks");
	// 700 a week, scaled to the six days that have happened.
	assert.equal(s.usual.range.median.amount, "600.00");
	assert.equal(s.delta?.amount, "600.00");
	assert.equal(s.delta?.sign, "up");
});

test("with too little history there is no usual at all", () => {
	for (const dataStart of ["2026-12-01", "2026-11-24", null]) {
		const s = run({
			dataStart,
			txs: [tx("2026-12-01", 2000)],
		});
		assert.equal(s.usual, null, String(dataStart));
		assert.equal(s.delta, null);
		assert.equal(s.categories[0]?.usual, null);
		assert.equal(s.categories[0]?.status, null);
		// No usual, so nothing to compare against: the headline is just the
		// reason, never "more/less than" or "about the same as".
		assert.equal(s.why.headline, "Groceries took the most, 100 %.");
		assert.doesNotMatch(s.why.headline, /than|same as/);
	}
});

test("a period with nothing in it is empty, not broken", () => {
	const s = run({ dataStart: null });
	assert.equal(s.spent.amount, "0.00");
	assert.equal(s.purchases, 0);
	assert.deepEqual(s.days, []);
	assert.equal(s.currency, "HUF");
	assert.equal(s.why.headline, "0 Ft on everyday spending.");
});

test("bars: one per day, with today and the days to come", () => {
	const s = run({
		through: "2026-12-02",
		txs: [tx("2026-12-01", 1000), tx("2026-12-01", 500), tx("2026-12-02", 200)],
		days: new Map([["2026-12-01", heavy("2026-12-01")]]),
	});
	assert.equal(s.barUnit, "day");
	assert.equal(s.bars.length, 7);
	assert.deepEqual(
		s.bars.map((b) => b.label),
		["M", "T", "W", "T", "F", "S", "S"],
	);
	assert.equal(s.bars[1]?.spent.amount, "1500.00");
	assert.equal(s.bars[1]?.heavy, true);
	assert.equal(s.bars[2]?.today, true);
	assert.equal(s.bars[1]?.today, false);
	assert.equal(s.bars[3]?.future, true);
	assert.equal(s.bars[2]?.future, false);
});

test("impulse: said wins; looks only counts when nothing was answered", () => {
	const a = tx("2026-12-01", 2000);
	const b = tx("2026-12-02", 1000);
	const c = tx("2026-12-03", 500); // said planned, but looks like a pattern
	const d = tx("2026-12-04", 800); // unanswered, looks like a pattern
	const e = tx("2026-12-04", 300, { time: "13:00" }); // answered with nothing
	const f = tx("2026-12-04", 400, { time: "14:00" }); // unanswered, no pattern
	const rent = tx("2026-12-01", 9000, { category: "rent", fixed: true });
	const said = new Map<string, PurchaseContextKind | null>([
		[a.id, "impulse"],
		[b.id, "rough_day"],
		[c.id, "planned"],
		[e.id, null],
		[rent.id, "impulse"],
	]);
	const looks = new Map([
		[c.id, "long Tuesdays"],
		[d.id, "long Tuesdays"],
		[e.id, "long Tuesdays"],
	]);
	const s = run({ txs: [a, b, c, d, e, f, rent], said, looks });
	assert.deepEqual(
		s.impulse.rows.map((r) => [r.row.id, r.source, r.reason]),
		[
			[d.id, "looks", "Looks like your long Tuesdays"],
			[b.id, "said", "You said: rough day"],
			[a.id, "said", "You said: just wanted it"],
		],
	);
	assert.equal(s.impulse.total.amount, "3800.00");
	// Everyday purchases without an answer: d and f (not e, not the rent).
	assert.equal(s.impulse.unanswered, 2);
	assert.equal(s.impulse.rows[1]?.row.said, "rough_day");
});

test("money in leaves out the user's own account", () => {
	const s = run({
		ins: [
			inc("2026-12-01", 100000, "salary", { payer: "ACME" }),
			inc("2026-12-02", 50000, "own_account", { payer: "Own savings" }),
			inc("2026-12-03", 2000, null, { payer: "Shop Kft" }),
		],
	});
	assert.equal(s.in.amount, "102000.00");
	assert.deepEqual(
		s.moneyIn.bySource.map((x) => [x.label, x.money.amount]),
		[
			["Salary or wages", "100000.00"],
			["Shop Kft", "2000.00"],
		],
	);
	assert.deepEqual(
		s.moneyIn.bySource.map((x) => x.payer),
		[false, true],
	);
	// The list still shows every row, newest first.
	assert.deepEqual(
		s.moneyIn.rows.map((r) => [r.title, r.unknown]),
		[
			["Shop Kft", true],
			["Own savings", false],
			["ACME", false],
		],
	);
	assert.equal(s.moneyIn.rows[2]?.detail, "Salary or wages");
	assert.equal(
		s.why.moneyIn,
		"The most came as salary or wages: 100 000 Ft of 102 000 Ft.",
	);
});

test("money in from one source is 'all of it'", () => {
	const s = run({ ins: [inc("2026-12-01", 5000, "allowance")] });
	assert.equal(s.why.moneyIn, "All of it came from family.");
	assert.equal(run({}).why.moneyIn, null);
});

test("friends: sent, paid back, and who is who", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 3000, {
				category: null,
				person: true,
				title: "Anna",
				key: "anna",
			}),
			tx("2026-12-02", 1000, {
				category: "restaurant",
				person: true,
				title: "Bela",
				key: "bela",
			}),
			tx("2026-12-02", 50000, {
				category: "rent",
				fixed: true,
				person: true,
				title: "Landlord",
				key: "landlord",
			}),
		],
		ins: [
			inc("2026-12-03", 2000, "paid_back", {
				payer: "Anna",
				key: "anna",
				person: true,
			}),
			inc("2026-12-04", 500, null, {
				payer: "Cili",
				key: "cili",
				person: true,
			}),
			inc("2026-12-04", 700, null, {
				payer: "Shop Kft",
				key: "shopkft",
				person: false,
			}),
		],
	});
	assert.equal(s.friends.sent.amount, "4000.00");
	assert.equal(s.friends.back.amount, "2000.00");
	assert.deepEqual(s.friends.net, {
		amount: "2000.00",
		currency: "HUF",
		sign: "down",
	});
	assert.deepEqual(
		s.friends.people.map((p) => [p.name, p.sent.amount, p.back.amount]),
		[
			["Anna", "3000.00", "2000.00"],
			["Bela", "1000.00", "0.00"],
		],
	);
	assert.equal(
		s.why.friends,
		"You covered 2 000 Ft more for friends than came back.",
	);
});

test("friends lines: ahead, square, and nothing back", () => {
	const sent = (amount: number) =>
		tx("2026-12-01", amount, {
			category: null,
			person: true,
			title: "Anna",
			key: "anna",
		});
	const back = (amount: number) =>
		inc("2026-12-02", amount, "paid_back", {
			payer: "Anna",
			key: "anna",
			person: true,
		});
	assert.equal(
		run({ txs: [sent(1000)], ins: [back(2000)] }).why.friends,
		"Friends paid back 1 000 Ft more than you sent them.",
	);
	const square = run({ txs: [sent(1000)], ins: [back(1000)] });
	assert.equal(
		square.why.friends,
		"You and your friends are square for this stretch.",
	);
	assert.equal(square.friends.net.sign, "same");
	assert.equal(
		run({ txs: [sent(3000)] }).why.friends,
		"You sent friends 3 000 Ft; nothing came back yet.",
	);
	assert.equal(run({ txs: [tx("2026-12-01", 100)] }).why.friends, null);
});

test("days are newest first, with what was spent and what came in", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 1000, { time: "09:00", title: "Early" }),
			tx("2026-12-01", 500, { time: "18:00", title: "Late" }),
			tx("2026-12-02", 70000, { category: "rent", fixed: true }),
			tx("2026-12-03", 300),
		],
		ins: [
			inc("2026-12-03", 4000, "salary"),
			inc("2026-12-03", 9000, "own_account"),
		],
		days: new Map([
			["2026-12-01", heavy("2026-12-01", { line: "Seven hours of lectures" })],
		]),
	});
	assert.deepEqual(
		s.days.map((d) => d.date),
		["2026-12-03", "2026-12-02", "2026-12-01"],
	);
	const [d3, d2, d1] = s.days;
	assert.equal(d1?.spent.amount, "1500.00");
	assert.deepEqual(
		d1?.rows.map((r) => r.title),
		["Late", "Early"],
	);
	assert.equal(d1?.context, "Seven hours of lectures");
	assert.equal(d2?.spent.amount, "0.00", "rent is not everyday spending");
	assert.equal(d2?.rows.length, 1);
	assert.equal(d3?.in.amount, "4000.00", "own account is not money in");
	assert.equal(d3?.rows.length, 3);
	assert.equal(d3?.context, null);
});

test("why: long and deadline days against the other days", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 3000),
			tx("2026-12-02", 3000),
			tx("2026-11-30", 1000),
			tx("2026-12-03", 1000),
			tx("2026-12-04", 1000),
		],
		days: new Map([
			["2026-11-30", light("2026-11-30")],
			["2026-12-01", heavy("2026-12-01")],
			["2026-12-02", heavy("2026-12-02", { deadline: true })],
			["2026-12-03", light("2026-12-03")],
			["2026-12-04", light("2026-12-04")],
		]),
	});
	assert.equal(
		s.why.days,
		"On your 2 long or deadline days you spent 3 000 Ft a day, 3.0× your other days.",
	);
});

test("why: busy days that did not push spending up", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 500),
			tx("2026-12-02", 500),
			tx("2026-11-30", 1000),
			tx("2026-12-03", 1000),
		],
		days: new Map([
			["2026-11-30", light("2026-11-30")],
			["2026-12-01", heavy("2026-12-01")],
			["2026-12-02", heavy("2026-12-02")],
			["2026-12-03", light("2026-12-03")],
		]),
	});
	assert.equal(
		s.why.days,
		"Busy days didn't push you to spend: 500 Ft a day on them, 1 000 Ft on lighter days.",
	);
});

test("why: without enough context the biggest day is named", () => {
	const spend = [tx("2026-12-01", 3000), tx("2026-12-03", 1000)];
	assert.equal(
		run({ txs: spend }).why.days,
		"Your biggest day was Tuesday 1 Dec: 3 000 Ft.",
	);
	assert.equal(
		run({
			txs: spend,
			days: new Map([["2026-12-01", heavy("2026-12-01", { deadline: true })]]),
		}).why.days,
		"Your biggest day was Tuesday 1 Dec: 3 000 Ft, with a deadline close.",
	);
	assert.equal(run({ txs: [tx("2026-12-01", 3000)] }).why.days, null);
});

test("why: the category furthest above its usual, and how many were on long days", () => {
	const coffee = (date: string) => tx(date, 500, { category: "coffee" });
	const s = run({
		txs: [
			...history({ groceries: 2000, coffee: 500 }),
			tx("2026-12-05", 2000),
			coffee("2026-12-01"),
			coffee("2026-12-01"),
			coffee("2026-12-02"),
			coffee("2026-12-02"),
			coffee("2026-12-03"),
			coffee("2026-12-04"),
		],
		days: new Map([
			["2026-12-01", heavy("2026-12-01")],
			["2026-12-02", heavy("2026-12-02")],
			["2026-12-03", light("2026-12-03")],
			["2026-12-04", light("2026-12-04")],
		]),
	});
	assert.equal(
		s.why.categories,
		"Coffee ran 2 500 Ft past your usual, 4 of 6 on long or deadline days.",
	);
	// The headline leads with the reasons: the category line, then the days
	// line. The amount and delta are on the screen's hero.
	assert.equal(
		s.why.headline,
		"Coffee ran 2 500 Ft past your usual, 4 of 6 on long or deadline days. On your 2 long or deadline days you spent 1 000 Ft a day, 2.0× your other days.",
	);
});

test("why: a late-night category, and a category under its usual", () => {
	const s = run({
		txs: [
			...history({ restaurant: 3000 }),
			tx("2026-12-01", 500, { category: "restaurant", time: "22:00" }),
		],
	});
	assert.equal(
		s.why.categories,
		"Eating out came in 2 500 Ft under your usual.",
	);

	const late = run({
		dataStart: null,
		txs: [
			tx("2026-12-01", 500, { category: "bars", time: "22:00" }),
			tx("2026-12-02", 500, { category: "bars", time: "23:30" }),
		],
	});
	assert.equal(
		late.why.categories,
		"Bars took the most, 100 %, 2 of 2 after 21:00.",
	);
});

// whyLines called directly: a period with a usual but no reason at all (no
// category line, no days line), which a real period with spending never has.
const noReason = (spent: number, median: number | null) =>
	whyLines({
		currency: "HUF",
		spent,
		median,
		usual: { against: "your last 8 weeks" } as PeriodUsual,
		everyday: [],
		categories: [],
		catTxs: new Map(),
		impulseTx: [],
		impulseTotal: 0,
		unanswered: 0,
		bySource: [],
		sent: 0,
		back: 0,
		days: new Map(),
		said: new Map(),
		from: FROM,
		to: TO,
		through: TO,
		today: null,
	});

test("why: with no reason the headline says 'about the same' when the change is small", () => {
	const w = noReason(2400, 2000);
	assert.equal(w.categories, null);
	assert.equal(w.days, null);
	assert.equal(
		w.headline,
		"2 400 Ft on everyday spending, about the same as your last 8 weeks.",
	);
});

test("why: with no reason the headline says more or less against the usual", () => {
	assert.equal(
		noReason(5000, 2500).headline,
		"5 000 Ft on everyday spending, 2 500 Ft more than your last 8 weeks.",
	);
	assert.equal(
		noReason(3000, 5000).headline,
		"3 000 Ft on everyday spending, 2 000 Ft less than your last 8 weeks.",
	);
	// A real period with nothing spent: the usual is the only thing to say.
	const s = run({ txs: history({ groceries: 5000 }) });
	assert.equal(
		s.why.headline,
		"0 Ft on everyday spending, 5 000 Ft less than your last 8 weeks.",
	);
});

test("why: the headline leads with the reason, not the amount", () => {
	const s = run({
		txs: [
			...history({ groceries: 2000, coffee: 500 }),
			tx("2026-12-01", 2000),
			tx("2026-12-01", 400, { category: "coffee" }),
		],
	});
	assert.equal(s.why.headline, s.why.categories);
	const less = run({
		txs: [...history({ groceries: 5000 }), tx("2026-12-01", 3000)],
	});
	assert.equal(
		less.why.headline,
		"Groceries came in 2 000 Ft under your usual.",
	);
});

test("why: impulse lines", () => {
	const none = run({
		txs: [tx("2026-12-01", 100), tx("2026-12-02", 100)],
	});
	const NOTHING =
		"Nothing you marked as impulse, and nothing that fits one of your patterns.";
	assert.equal(none.why.impulse, NOTHING);
	const one = run({ txs: [tx("2026-12-01", 100)] });
	assert.equal(one.why.impulse, NOTHING);

	const a = tx("2026-12-01", 2000);
	const b = tx("2026-12-02", 3000);
	const plain = run({
		txs: [a, b],
		said: new Map<string, PurchaseContextKind | null>([
			[a.id, "impulse"],
			[b.id, "planned"],
		]),
	});
	assert.equal(
		plain.why.impulse,
		"1 unplanned buy for 2 000 Ft, 40 % of what you spent.",
	);

	const x = tx("2026-12-01", 1000, { time: "22:30" });
	const y = tx("2026-12-02", 2000, { time: "23:00" });
	const lateNight = run({
		txs: [x, y],
		said: new Map<string, PurchaseContextKind | null>([
			[x.id, "impulse"],
			[y.id, "rough_day"],
		]),
	});
	assert.equal(
		lateNight.why.impulse,
		"2 unplanned buys for 3 000 Ft: 2 of 2 after 21:00.",
	);

	const answered = run({
		txs: [a],
		said: new Map<string, PurchaseContextKind | null>([[a.id, "planned"]]),
	});
	assert.equal(answered.why.impulse, null);
});

test("another currency is kept apart from the main one", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 2000),
			tx("2026-12-02", 1000),
			tx("2026-12-03", 10, { currency: "EUR" }),
		],
	});
	assert.equal(s.currency, "HUF");
	assert.equal(s.spent.amount, "3000.00");
});

test("friends: a parent's allowance is not a friend paying back", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 3000, {
				category: null,
				person: true,
				title: "Anna",
				key: "anna",
			}),
		],
		ins: [
			inc("2026-12-02", 50000, null, {
				payer: "Kovacs Maria",
				key: "kovacsmaria",
				person: true,
			}),
		],
	});
	assert.equal(s.friends.back.amount, "0.00");
	assert.deepEqual(
		s.friends.people.map((p) => p.name),
		["Anna"],
	);
	assert.equal(s.in.amount, "50000.00");
});

test("friends: an unsorted split paid back by someone you paid is counted", () => {
	const s = run({
		txs: [
			tx("2026-12-01", 6000, {
				category: null,
				person: true,
				title: "Nagy Anna",
				key: "nagyanna",
			}),
		],
		ins: [
			inc("2026-12-02", 3000, null, {
				payer: "Nagy Anna",
				key: "paymentfromnagyanna",
				nameKey: "nagyanna",
				person: true,
			}),
		],
	});
	assert.equal(s.friends.back.amount, "3000.00");
	assert.deepEqual(
		s.friends.people.map((p) => [p.name, p.sent.amount, p.back.amount]),
		[["Nagy Anna", "6000.00", "3000.00"]],
	);
});

test("money in: unsorted money is grouped by payer, with the why line", () => {
	const s = run({
		ins: [
			inc("2026-12-01", 1000, null, { payer: "Brightside" }),
			inc("2026-12-02", 2000, null, { payer: "Brightside" }),
			inc("2026-12-03", 500, "salary", { payer: "ACME" }),
		],
	});
	assert.deepEqual(
		s.moneyIn.bySource.map((x) => [x.label, x.money.amount, x.payer]),
		[
			["Brightside", "3000.00", true],
			["Salary or wages", "500.00", false],
		],
	);
	assert.equal(
		s.why.moneyIn,
		"The most came from Brightside: 3 000 Ft of 3 500 Ft.",
	);
	assert.equal(
		run({ ins: [inc("2026-12-01", 900, "salary")] }).why.moneyIn,
		"All of it came as salary or wages.",
	);
	assert.equal(
		run({ ins: [inc("2026-12-01", 900, null, { payer: "Kovács" })] }).why
			.moneyIn,
		"All of it came from Kovács.",
	);
});

test("why: a category above its usual names the one purchase behind it", () => {
	const ikea = tx("2026-12-02", 12000, {
		category: "shopping",
		title: "IKEA",
	});
	const small = tx("2026-12-03", 3000, { category: "shopping", title: "Zara" });
	const base2 = [...history({ shopping: 2000 }), small];
	const withSaid = run({
		txs: [...base2, ikea],
		said: new Map<string, PurchaseContextKind | null>([[ikea.id, "planned"]]),
	});
	assert.equal(
		withSaid.why.categories,
		"Shopping ran 13 000 Ft past your usual, mostly IKEA (12 000 Ft, planned).",
	);
	const noSaid = run({ txs: [...base2, ikea] });
	assert.match(noSaid.why.categories ?? "", /, mostly IKEA \(12 000 Ft\)\.$/);
	// A person is never named, and a purchase under 40 % is not "mostly".
	const person = tx("2026-12-02", 12000, {
		category: "shopping",
		title: "Nagy Anna",
		person: true,
	});
	assert.doesNotMatch(
		run({ txs: [...base2, person] }).why.categories ?? "",
		/mostly/,
	);
	const parts = [1, 2, 3, 4, 5].map((d) =>
		tx(`2026-12-0${d}`, 3000, { category: "shopping" }),
	);
	assert.doesNotMatch(
		run({ txs: [...history({ shopping: 2000 }), ...parts] }).why.categories ??
			"",
		/mostly/,
	);
});

test("why: while the period runs, today is left out of the long-day comparison", () => {
	const t = [
		tx("2026-11-30", 1000),
		tx("2026-12-01", 3000),
		tx("2026-12-02", 3000),
		tx("2026-12-03", 1000),
		tx("2026-12-04", 1000),
		tx("2026-12-05", 90000),
	];
	const days = new Map([
		["2026-11-30", light("2026-11-30")],
		["2026-12-01", heavy("2026-12-01")],
		["2026-12-02", heavy("2026-12-02")],
		["2026-12-03", light("2026-12-03")],
		["2026-12-04", light("2026-12-04")],
		["2026-12-05", light("2026-12-05")],
	]);
	const running = run({
		txs: t,
		days,
		through: "2026-12-05",
		today: "2026-12-05",
	});
	assert.equal(
		running.why.days,
		"On your 2 long or deadline days you spent 3 000 Ft a day, 3.0× your other days.",
	);
	// Finished period: the 5th counts as a light day.
	const done = run({ txs: t, days, through: TO });
	assert.match(done.why.days ?? "", /^Busy days didn't push|^Your biggest/);
});

test("why: a period ending today leaves today out of the long-day comparison", () => {
	const t = [
		tx("2026-11-30", 1000),
		tx("2026-12-01", 3000),
		tx("2026-12-02", 3000),
		tx("2026-12-03", 1000),
		tx("2026-12-04", 1000),
		tx("2026-12-05", 90000),
	];
	const days = new Map([
		["2026-11-30", light("2026-11-30")],
		["2026-12-01", heavy("2026-12-01")],
		["2026-12-02", heavy("2026-12-02")],
		["2026-12-03", light("2026-12-03")],
		["2026-12-04", light("2026-12-04")],
		["2026-12-05", light("2026-12-05")],
	]);
	const ending = run({
		txs: t,
		days,
		to: "2026-12-05",
		through: "2026-12-05",
		today: "2026-12-05",
	});
	assert.equal(
		ending.why.days,
		"On your 2 long or deadline days you spent 3 000 Ft a day, 3.0× your other days.",
	);
	// Same period, but today is a later day: the 5th is complete and counts.
	const past = run({
		txs: t,
		days,
		to: "2026-12-05",
		through: "2026-12-05",
		today: "2026-12-06",
	});
	assert.match(past.why.days ?? "", /^Busy days didn't push|^Your biggest/);
});
