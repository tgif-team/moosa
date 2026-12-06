import assert from "node:assert/strict";
import type { AskDeps } from "../../src/lib/moosa/ask";
import type { DayFacts, ReportRow } from "../../src/lib/moosa/report";

/**
 * #224: the 25-question benchmark for "Ask Moosa answers any in-scope
 * question about the user's own money, days and habits".
 *
 * One persona (a university student in Budapest), one fixed "now", and 25
 * questions. Every expectation is worked out here with plain filters and sums
 * from the fixture rows, never by calling the report code, so a wrong period,
 * total, category or shop in the report shows up as a failed expectation.
 * The live runner can reuse `QUESTIONS`, `AT`, `personaReportData()`.
 */

export const USER = "u1";
/** Today is Sunday 2026-12-06 (Europe/Budapest), 18:00 local. */
export const TODAY = "2026-12-06";
export const AT = new Date("2026-12-06T17:00:00Z");
/** The real name of the person paid in the ski trip rows: it is masked before the code sees it. */
export const PERSON_NAME = "Kovács Bence";
const FIRST_DAY = "2026-09-01";

// ---------------------------------------------------------------------------
// Dates and money, written out here on purpose (not the app's helpers).

const DAY_MS = 86_400_000;
export const addDays = (date: string, n: number) =>
	new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY_MS)
		.toISOString()
		.slice(0, 10);
/** 0 = Monday ... 6 = Sunday. */
const weekdayOf = (date: string) =>
	(new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];
const dayWords = (d: string) =>
	`${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
/** "1–30 November", "7 November – 6 December", "14 November". */
export const rng = (from: string, to: string) =>
	from === to
		? dayWords(from)
		: from.slice(0, 7) === to.slice(0, 7)
			? `${Number(from.slice(8))}–${dayWords(to)}`
			: `${dayWords(from)} – ${dayWords(to)}`;
/** HUF as the app writes it: whole forints, a space between thousands, " Ft". */
export const ft = (n: number) =>
	`${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Ft`;
const pct = (part: number, whole: number) =>
	`${whole > 0 ? Math.round((part / whole) * 100) : 0}%`;
const vs = (now: number, before: number, than: string) => {
	const diff = now - before;
	if (before > 0 && Math.abs(diff) < before * 0.1)
		return `about the same as ${than}`;
	return diff > 0
		? `${ft(Math.abs(diff))} more than ${than}`
		: `${ft(Math.abs(diff))} less than ${than}`;
};

const CAT_EN: Record<string, string> = {
	fast_food: "fast food",
	delivery: "food delivery",
	restaurant: "eating out",
	groceries: "groceries",
	coffee: "coffee",
	bars: "bars",
	transport: "transport",
	shopping: "shopping",
	entertainment: "entertainment",
};
const CAT_HU: Record<string, string> = {
	groceries: "bevásárlás",
	delivery: "ételrendelés",
};
const WEEKDAYS = [
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
	"Sunday",
];

// ---------------------------------------------------------------------------
// The persona's purchases.

const offset = (date: string) => (date < "2026-10-25" ? "+02:00" : "+01:00");

type Extra = Partial<
	Pick<ReportRow, "said" | "label" | "pattern" | "fixedCost">
>;

export type Persona = {
	rows: ReportRow[];
	firstDay: string;
	days: Map<string, DayFacts>;
	specialDays: { kind: string; from: string; to: string }[];
};

export function buildPersona(): Persona {
	const rows: ReportRow[] = [];
	const perDay = new Map<string, number>();
	const add = (
		date: string,
		time: string,
		shop: string | null,
		category: string | null,
		amount: number,
		extra: Extra = {},
	) => {
		const n = (perDay.get(date) ?? 0) + 1;
		perDay.set(date, n);
		rows.push({
			id: `r:${date}:${n}`,
			amount: `${amount}.00`,
			currency: "HUF",
			shop,
			category,
			occurredAt: new Date(`${date}T${time}:00${offset(date)}`),
			dateOnly: false,
			fixedCost: extra.fixedCost ?? false,
			said: extra.said ?? null,
			label: extra.label ?? null,
			pattern: extra.pattern ?? null,
		});
	};
	const round10 = (n: number) => Math.round(n / 10) * 10;
	const dates: string[] = [];
	for (let d = FIRST_DAY; d <= TODAY; d = addDays(d, 1)) dates.push(d);

	dates.forEach((date, i) => {
		const w = weekdayOf(date);
		if (date.endsWith("-01"))
			add(date, "09:00", "Bank transfer", "rent", 150000, { fixedCost: true });
		if (i % 9 !== 4)
			add(
				date,
				w >= 5 ? "11:20" : "17:30",
				["Spar", "Lidl", "Aldi"][i % 3] as string,
				"groceries",
				round10(2400 + ((i * 173) % 1700)),
			);
		if (w < 5)
			add(
				date,
				"08:40",
				i % 2 === 0 ? "Espresso Embassy" : "Costa",
				"coffee",
				780 + ((i * 47) % 260),
			);
		if (i % 4 === 1)
			add(
				date,
				i % 8 === 1 ? "22:35" : "20:10",
				i % 3 === 0 ? "Foodora" : "Wolt",
				"delivery",
				3300 + ((i * 229) % 2600),
			);
		if (i % 6 === 2)
			add(
				date,
				"13:15",
				i % 12 === 2 ? "Burger King" : "McDonald's",
				"fast_food",
				2100 + ((i * 131) % 900),
			);
		if (w < 5 && i % 2 === 0) add(date, "08:10", "BKK", "transport", 700);
		if (i % 5 === 3)
			add(date, "21:50", "Bolt", "transport", 1800 + ((i * 83) % 1400));
		if (w === 4)
			add(date, "22:20", "Szimpla", "bars", 3800 + ((i * 97) % 1800));
		if (i % 17 === 5)
			add(
				date,
				"19:00",
				"Cinema City",
				"entertainment",
				3200 + ((i * 61) % 700),
			);
	});

	// Shopping: Zara and Decathlon over the months, then November's story.
	add("2026-09-12", "15:00", "Decathlon", "shopping", 8990);
	add("2026-09-26", "15:00", "Zara", "shopping", 7490);
	add("2026-10-10", "15:00", "Zara", "shopping", 6990);
	add("2026-10-24", "15:00", "Decathlon", "shopping", 5490);
	add("2026-11-07", "16:20", "Zara", "shopping", 29990, { said: "impulse" });
	add("2026-11-20", "16:00", "Decathlon", "shopping", 18990, {
		said: "planned",
	});
	add("2026-12-04", "15:30", "Zara", "shopping", 9990);
	// Delivery on long class days, noticed as a habit.
	for (const [date, amount] of [
		["2026-11-10", 5150],
		["2026-11-17", 4720],
		["2026-11-24", 5380],
	] as const)
		add(date, "20:30", "Foodora", "delivery", amount, {
			pattern: "food delivery on long days",
		});
	// The ski trip, 13-15 November.
	add("2026-11-13", "07:30", "OBB", "transport", 9800);
	add("2026-11-13", "10:00", "Skicircus", "entertainment", 21800);
	add("2026-11-14", "13:00", "Hütte", "restaurant", 12300, { said: "treat" });
	add("2026-11-14", "18:00", "Bank transfer", null, 24000, {
		label: "my half of the ski trip",
	});
	add("2026-11-14", "23:20", "Après Bar", "bars", 6400);
	add("2026-11-15", "16:00", "OBB", "transport", 9400);
	add("2026-11-15", "18:30", "Bank transfer", null, 16500, {
		label: "my half of the ski trip",
	});
	// A busy Tuesday: long class day, deadline near, big late delivery.
	add("2026-12-01", "21:40", "Wolt", "delivery", 11900);
	add("2026-12-01", "23:10", "Foodora", "delivery", 7400);
	// Yesterday.
	add("2026-12-05", "19:00", "Cinema City", "entertainment", 3450);
	add("2026-12-05", "22:40", "Wolt", "delivery", 4880);

	// Day facts: school days, gym days, a check-in, scores for the last 3 weeks.
	const days = new Map<string, DayFacts>();
	const hours = [4, 8, 5, 6, 3];
	dates.forEach((date, i) => {
		const w = weekdayOf(date);
		const f: DayFacts = {};
		if (w < 5) {
			f.hoursBooked = hours[w] as number;
			f.longDay = (hours[w] as number) >= 8;
			f.deadline = date === "2026-11-24" || date === "2026-12-01";
		}
		if ((w === 0 || w === 2) && i % 2 === 0) f.trained = true;
		if (date >= "2026-11-13" && date <= "2026-11-15") f.special = "ski trip";
		if (date >= "2026-11-16" && date < TODAY) {
			f.score = 55 + ((i * 7) % 35);
			f.reasons = ["Spending stayed close to your usual"];
		}
		days.set(date, f);
	});
	days.set("2026-12-01", {
		hoursBooked: 9,
		longDay: true,
		deadline: true,
		feel: "tired",
		tags: ["exam"],
		score: 38,
		reasons: ["Late delivery after a long class day"],
	});
	return {
		rows,
		firstDay: FIRST_DAY,
		days,
		specialDays: [{ kind: "trip", from: "2026-11-13", to: "2026-11-15" }],
	};
}

const PERSONA = buildPersona();
export const personaRows = (): ReportRow[] => PERSONA.rows;

/** The fake report loader: the persona's rows with a local day in [from, to]. */
export function personaReportData(): AskDeps["reportData"] {
	return async (_userId, from, to, daysFrom, calendar) => ({
		rows: PERSONA.rows.filter((r) => {
			const d = dayOf(r);
			return d >= from && d <= to;
		}),
		firstDay: PERSONA.firstDay,
		days: calendar
			? new Map([...PERSONA.days].filter(([d]) => d >= daysFrom && d <= to))
			: new Map(),
		specialDays: calendar ? PERSONA.specialDays : [],
	});
}

// ---------------------------------------------------------------------------
// Independent calculation helpers (plain filters and sums).

/** The local day a row was generated for (encoded in its id). */
const dayOf = (r: ReportRow) => r.id.split(":")[1] as string;
const spending = () => PERSONA.rows.filter((r) => !r.fixedCost);
const bills = (from: string, to: string) =>
	PERSONA.rows.filter((r) => r.fixedCost && dayOf(r) >= from && dayOf(r) <= to);
const between = (from: string, to: string, rows = spending()) =>
	rows.filter((r) => dayOf(r) >= from && dayOf(r) <= to);
const total = (rows: ReportRow[]) =>
	rows.reduce((s, r) => s + Number(r.amount), 0);
function ranked<K>(rows: ReportRow[], key: (r: ReportRow) => K) {
	const m = new Map<K, ReportRow[]>();
	for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
	return [...m]
		.map(([k, list]) => ({ key: k, sum: total(list), n: list.length }))
		.sort((a, b) => b.sum - a.sum);
}
const isShop = (r: ReportRow) => r.shop !== null && r.shop !== "Bank transfer";
const biggestFirst = (rows: ReportRow[]) =>
	[...rows].sort((a, b) => Number(b.amount) - Number(a.amount));
/** The average of `totalOf` over each earlier stretch that starts on or after the first day. */
const average = (
	stretches: [string, string][],
	totalOf: (p: [string, string]) => number,
) => {
	const used = stretches.filter(([from]) => from >= FIRST_DAY);
	return used.reduce((s, p) => s + totalOf(p), 0) / used.length;
};
const OCT: [string, string] = ["2026-10-01", "2026-10-31"];
const SEP: [string, string] = ["2026-09-01", "2026-09-30"];
const NOV: [string, string] = ["2026-11-01", "2026-11-30"];
const DEC: [string, string] = ["2026-12-01", "2026-12-06"];
const LAST30: [string, string] = [addDays(TODAY, -29), TODAY];
const stretchesBefore = (p: [string, string], step: number, n: number) =>
	Array.from({ length: n }, (_, i): [string, string] => [
		addDays(p[0], -step * (i + 1)),
		addDays(p[1], -step * (i + 1)),
	]);
const usualOf = (months: [string, string][], pick: (r: ReportRow) => boolean) =>
	average(months, ([a, b]) => total(between(a, b).filter(pick)));

// ---------------------------------------------------------------------------
// Reading the report the model was given.

export type Json = Record<string, unknown>;
export function get(o: unknown, path: string): unknown {
	return path
		.split(".")
		.reduce<unknown>(
			(a, k) => (a == null ? undefined : (a as Record<string, unknown>)[k]),
			o,
		);
}
const s = (o: unknown, path: string) => String(get(o, path));
const is = (r: unknown, path: string, expected: unknown) =>
	assert.deepEqual(get(r, path), expected, `report.${path}`);

function period(r: unknown, p: [string, string], rows = between(p[0], p[1])) {
	is(r, "from", p[0]);
	is(r, "to", p[1]);
	is(r, "spent", ft(total(rows)));
	is(r, "count", rows.length);
}

// ---------------------------------------------------------------------------
// The 25 questions.

export type Question = {
	id: number;
	question: string;
	/** What the user asked just before (a minute earlier), for follow-ups. */
	history?: { question: string; minutesAgo: number };
	/** Also run with the topic check saying "advice" at 0.9. */
	alsoAdviceTopic?: boolean;
	lang: "en" | "hu";
	/** The period the report must hold. */
	period: { from: string; to: string };
	/** A fact a code-written answer must contain (the period or focus total). */
	key: string;
	/** Asserts the report holds the right facts. */
	check: (report: Json) => void;
	/** A correct answer a good model would write from the report. */
	reply: (report: Json) => string;
};

const q5Text = "How much did I spend on delivery in November?";

const novTotal = () => total(between(...NOV));
const monthCats = (p: [string, string]) =>
	ranked(between(...p), (r) => r.category);
const monthShops = (p: [string, string]) =>
	ranked(between(...p).filter(isShop), (r) => r.shop);
const catKey = (c: string | null) => CAT_EN[c ?? ""] ?? "uncategorised";

const tripRows = () => between("2026-11-13", "2026-11-15");
const tripLabelRows = (p: [string, string]) =>
	between(...p).filter((r) => r.label === "my half of the ski trip");

export const QUESTIONS: Question[] = [
	{
		id: 1,
		question:
			"How was my November? What was my biggest expense category, and what were my worst purchases, like impulse buying-wise?",
		alsoAdviceTopic: true,
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const top = monthCats(NOV)[0];
			is(r, "categories.0.category", "groceries");
			assert.equal(top?.key, "groceries", "fixture: groceries lead November");
			is(r, "categories.0.spent", ft(top?.sum ?? 0));
			is(r, "categories.0.share", pct(top?.sum ?? 0, novTotal()));
			is(r, "biggest.0.shop", "Zara");
			is(r, "biggest.0.amount", ft(29990));
			is(r, "impulse.0.shop", "Zara");
			is(r, "impulse.0.amount", ft(29990));
			is(r, "impulse.0.yourAnswer", true);
			const impulse = get(r, "impulse") as { shop: string; amount: string }[];
			assert.ok(
				impulse.some((x) => x.shop === "Hütte"),
				"the treat restaurant is listed",
			);
			assert.ok(
				!impulse.some((x) => x.shop === "Decathlon" && x.amount === ft(18990)),
				"the planned purchase is not an impulse buy",
			);
		},
		reply: (r) =>
			`From ${s(r, "range")} you spent ${s(r, "spent")}. Most went on ${s(r, "categories.0.category")}: ${s(r, "categories.0.spent")}. The purchase that looks most like an impulse buy is ${s(r, "impulse.0.shop")} for ${s(r, "impulse.0.amount")}, and you said so yourself. Next step: look at ${s(r, "impulse.0.shop")} first.`,
	},
	{
		id: 2,
		question: "What was my biggest expense category last month?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const top = monthCats(NOV)[0];
			is(r, "categories.0.category", "groceries");
			is(r, "categories.0.spent", ft(top?.sum ?? 0));
			is(r, "billsLeftOut", ft(total(bills(...NOV))));
		},
		reply: (r) =>
			`Last month, ${s(r, "range")}, most went on ${s(r, "categories.0.category")}: ${s(r, "categories.0.spent")} of ${s(r, "spent")}. Your top shop was ${s(r, "shops.0.shop")}. Next step: look at your ${s(r, "shops.0.shop")} purchases.`,
	},
	{
		id: 3,
		question: "What were my biggest purchases in November?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const top = biggestFirst(between(...NOV)).slice(0, 3);
			top.forEach((row, i) => {
				is(r, `biggest.${i}.shop`, row.shop);
				is(r, `biggest.${i}.amount`, ft(Number(row.amount)));
			});
		},
		reply: (r) =>
			`Your biggest purchase in ${s(r, "range")} was ${s(r, "biggest.0.shop")} for ${s(r, "biggest.0.amount")}, then ${s(r, "biggest.1.shop")} ${s(r, "biggest.1.amount")} and ${s(r, "biggest.2.shop")} ${s(r, "biggest.2.amount")}. Next step: ask me why ${s(r, "biggest.0.shop")} happened.`,
	},
	{
		id: 4,
		question: "Which November purchases were impulse buys?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			is(r, "impulse.0.shop", "Zara");
			is(r, "impulse.0.amount", ft(29990));
			is(r, "impulse.0.yourAnswer", true);
			const impulse = get(r, "impulse") as { shop: string; amount: string }[];
			assert.ok(
				!impulse.some((x) => x.shop === "Decathlon" && x.amount === ft(18990)),
				"the planned purchase is absent",
			);
			const said = between(...NOV).filter((x) => x.said).length;
			is(r, "youAnswered", said);
		},
		reply: (r) =>
			`You said ${s(r, "impulse.0.shop")} for ${s(r, "impulse.0.amount")} was an impulse buy. Another one that looks like it is ${s(r, "impulse.1.shop")} for ${s(r, "impulse.1.amount")}. Next step: look at ${s(r, "impulse.1.shop")}.`,
	},
	{
		id: 5,
		question: q5Text,
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(total(between(...NOV).filter((r) => r.category === "delivery"))),
		check: (r) => {
			period(r, NOV);
			const rows = between(...NOV).filter((x) => x.category === "delivery");
			is(r, "focus.what", "food delivery");
			is(r, "focus.spent", ft(total(rows)));
			is(r, "focus.purchases", rows.length);
			is(r, "focus.share", pct(total(rows), novTotal()));
			const shops = ranked(rows, (x) => x.shop);
			is(r, "focus.shops.0.shop", shops[0]?.key);
			is(r, "focus.shops.0.spent", ft(shops[0]?.sum ?? 0));
			const usual = usualOf([OCT, SEP], (x) => x.category === "delivery");
			is(r, "focus.usual", ft(usual));
			is(r, "focus.vs", vs(total(rows), usual, "usual"));
		},
		reply: (r) =>
			`From ${s(r, "range")} you spent ${s(r, "focus.spent")} on ${s(r, "focus.what")} in ${s(r, "focus.purchases")} orders, most of it at ${s(r, "focus.shops.0.shop")} (${s(r, "focus.shops.0.spent")}). That is ${s(r, "focus.vs")}. Next step: look at the late evening orders.`,
	},
	{
		id: 6,
		question: "Was November more than usual?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const usual = usualOf([OCT, SEP], () => true);
			is(r, "usual.basis", "the 2 months before");
			is(r, "usual.spent", ft(usual));
			is(r, "usual.vs", vs(novTotal(), usual, "usual"));
		},
		reply: (r) =>
			`From ${s(r, "range")} you spent ${s(r, "spent")}, which is ${s(r, "usual.vs")} (your usual is ${s(r, "usual.spent")}). Most went on ${s(r, "categories.0.category")}. Next step: look at ${s(r, "shops.0.shop")}.`,
	},
	{
		id: 7,
		question: "How does November compare to October?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const oct = total(between(...OCT));
			is(r, "compare.range", rng(...OCT));
			is(r, "compare.spent", ft(oct));
			is(r, "compare.purchases", between(...OCT).length);
			is(r, "compare.vs", vs(novTotal(), oct, rng(...OCT)));
		},
		reply: (r) =>
			`In ${s(r, "range")} you spent ${s(r, "spent")}, which is ${s(r, "compare.vs")} (${s(r, "compare.spent")}). Your top shop this time was ${s(r, "shops.0.shop")}. Next step: look at ${s(r, "categories.0.category")}.`,
	},
	{
		id: 8,
		question: "How did last week go?",
		lang: "en",
		period: { from: "2026-11-23", to: "2026-11-29" },
		key: ft(total(between("2026-11-23", "2026-11-29"))),
		check: (r) => {
			const wk: [string, string] = ["2026-11-23", "2026-11-29"];
			period(r, wk);
			const rows = between(...wk);
			const day = ranked(rows, (x) => dayOf(x))[0];
			is(r, "busiestDays.0.spent", ft(day?.sum ?? 0));
			is(r, "busiestDays.0.date", rng(day?.key ?? "", day?.key ?? ""));
			const usual = average(stretchesBefore(wk, 7, 4), ([a, b]) =>
				total(between(a, b)),
			);
			is(r, "usual.spent", ft(usual));
			is(r, "usual.vs", vs(total(rows), usual, "usual"));
		},
		reply: (r) =>
			`From ${s(r, "range")} you spent ${s(r, "spent")} in ${s(r, "count")} purchases, which is ${s(r, "usual.vs")}. The busiest day was ${s(r, "busiestDays.0.date")} with ${s(r, "busiestDays.0.spent")}, mostly ${s(r, "busiestDays.0.top")}. Next step: ask me why that day was busy.`,
	},
	{
		id: 9,
		question: "How is this week going compared to last week?",
		lang: "en",
		period: { from: "2026-11-30", to: TODAY },
		key: ft(total(between("2026-11-30", TODAY))),
		check: (r) => {
			period(r, ["2026-11-30", TODAY]);
			is(r, "soFar", true);
			const last = total(between("2026-11-23", "2026-11-29"));
			const now = total(between("2026-11-30", TODAY));
			is(r, "compare.range", rng("2026-11-23", "2026-11-29"));
			is(r, "compare.spent", ft(last));
			is(r, "compare.vs", vs(now, last, rng("2026-11-23", "2026-11-29")));
		},
		reply: (r) =>
			`So far this week (${s(r, "range")}) you spent ${s(r, "spent")}, which is ${s(r, "compare.vs")}. Your top shop is ${s(r, "shops.0.shop")}. Next step: look at ${s(r, "busiestDays.0.day")}.`,
	},
	{
		id: 10,
		question: "Why was Tuesday so expensive?",
		lang: "en",
		period: { from: "2026-12-01", to: "2026-12-01" },
		key: ft(total(between("2026-12-01", "2026-12-01"))),
		check: (r) => {
			const rows = between("2026-12-01", "2026-12-01");
			period(r, ["2026-12-01", "2026-12-01"]);
			is(r, "kind", "day");
			is(r, "context.hoursBooked", 9);
			is(r, "context.longDay", true);
			is(r, "context.deadlineNear", true);
			is(r, "context.feel", "tired");
			is(r, "context.tags", ["exam"]);
			is(r, "context.score", 38);
			is(r, "biggest.0.shop", "Wolt");
			is(r, "biggest.0.amount", ft(11900));
			is(r, "biggest.0.time", "21:40");
			assert.ok(rows.length >= 4);
		},
		reply: (r) =>
			`${s(r, "range")}: you spent ${s(r, "spent")}, mostly at ${s(r, "biggest.0.shop")} (${s(r, "biggest.0.amount")}) in the evening. It was a long class day with ${s(r, "context.hoursBooked")} hours booked and a deadline near, and you felt ${s(r, "context.feel")}. Next step: look at the late orders.`,
	},
	{
		id: 11,
		question: "Why did I spend so much on 14 November?",
		lang: "en",
		period: { from: "2026-11-14", to: "2026-11-14" },
		key: ft(total(between("2026-11-14", "2026-11-14"))),
		check: (r) => {
			const rows = between("2026-11-14", "2026-11-14");
			period(r, ["2026-11-14", "2026-11-14"]);
			is(r, "kind", "day");
			is(r, "context.special", "ski trip");
			is(r, "biggest.0.shop", "Bank transfer");
			is(r, "biggest.0.amount", ft(24000));
			is(r, "biggest.0.label", "my half of the ski trip");
			is(r, "labelled.0.spent", ft(24000));
			is(r, "specialDays.0.kind", "trip");
			is(r, "specialDays.0.spent", ft(total(tripRows())));
			is(r, "specialDays.0.days", rng("2026-11-13", "2026-11-15"));
			assert.ok(rows.some((x) => x.shop === "Hütte"));
		},
		reply: (r) =>
			`On ${s(r, "range")} you spent ${s(r, "spent")}. The biggest was ${s(r, "biggest.0.shop")} for ${s(r, "biggest.0.amount")}, ${s(r, "labelled.0.label")}, and the trip days ${s(r, "specialDays.0.days")} came to ${s(r, "specialDays.0.spent")}. Next step: look at the ${s(r, "purchasesList.0.shop")} purchase.`,
	},
	{
		id: 12,
		question: "How much have I spent on the ski trip?",
		lang: "en",
		period: { from: LAST30[0], to: LAST30[1] },
		key: ft(total(tripLabelRows(LAST30))),
		check: (r) => {
			period(r, LAST30);
			const label = tripLabelRows(LAST30);
			is(r, "focus.what", "my half of the ski trip");
			is(r, "focus.spent", ft(total(label)));
			is(r, "focus.purchases", 2);
			is(r, "labelled.0.label", "my half of the ski trip");
			is(r, "labelled.0.spent", ft(40500));
			is(r, "specialDays.0.kind", "trip");
			is(r, "specialDays.0.spent", ft(total(tripRows())));
			is(r, "specialDays.0.purchases", tripRows().length);
		},
		reply: (r) =>
			`You spent ${s(r, "focus.spent")} on ${s(r, "focus.what")}. Everything you bought on the trip days ${s(r, "specialDays.0.days")} came to ${s(r, "specialDays.0.spent")}, with ${s(r, "biggest.2.shop")} among the biggest. Next step: look at the ${s(r, "biggest.2.shop")} purchase.`,
	},
	{
		id: 13,
		question: "How much did I spend on my trip in November?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(total(tripLabelRows(NOV))),
		check: (r) => {
			period(r, NOV);
			is(r, "focus.what", "my half of the ski trip");
			is(r, "focus.spent", ft(total(tripLabelRows(NOV))));
			is(r, "specialDays.0.spent", ft(total(tripRows())));
			is(r, "labelled.0.spent", ft(40500));
		},
		reply: (r) =>
			`In ${s(r, "range")} you spent ${s(r, "focus.spent")} on ${s(r, "focus.what")}, and ${s(r, "specialDays.0.spent")} in all on the trip days ${s(r, "specialDays.0.days")}, including ${s(r, "biggest.2.shop")}. Next step: look at the ${s(r, "biggest.2.shop")} purchase.`,
	},
	{
		id: 14,
		question: "Which shops did I spend the most at this month?",
		lang: "en",
		period: { from: DEC[0], to: DEC[1] },
		key: ft(total(between(...DEC))),
		check: (r) => {
			period(r, DEC);
			const shops = monthShops(DEC);
			is(r, "shops.0.shop", shops[0]?.key);
			is(r, "shops.0.spent", ft(shops[0]?.sum ?? 0));
			is(r, "shops.1.shop", shops[1]?.key);
			is(r, "shops.1.spent", ft(shops[1]?.sum ?? 0));
			is(r, "soFar", true);
		},
		reply: (r) =>
			`This month so far (${s(r, "range")}) you spent the most at ${s(r, "shops.0.shop")}: ${s(r, "shops.0.spent")}, then ${s(r, "shops.1.shop")}: ${s(r, "shops.1.spent")}. Next step: look at what ${s(r, "shops.0.shop")} was for.`,
	},
	{
		id: 15,
		question: "How much did I spend at Wolt in the last 3 months?",
		lang: "en",
		period: { from: "2026-09-01", to: TODAY },
		key: ft(
			total(between("2026-09-01", TODAY).filter((r) => r.shop === "Wolt")),
		),
		check: (r) => {
			period(r, ["2026-09-01", TODAY]);
			const wolt = between("2026-09-01", TODAY).filter(
				(x) => x.shop === "Wolt",
			);
			is(r, "focus.what", "Wolt");
			is(r, "focus.spent", ft(total(wolt)));
			is(r, "focus.purchases", wolt.length);
			is(r, "focus.shops.0.shop", "Wolt");
		},
		reply: (r) =>
			`From ${s(r, "range")} you spent ${s(r, "focus.spent")} at ${s(r, "focus.what")} in ${s(r, "focus.purchases")} orders. Next step: look at your late evening ${s(r, "focus.what")} orders.`,
	},
	{
		id: 16,
		question: "What did I spend in September?",
		lang: "en",
		period: { from: SEP[0], to: SEP[1] },
		key: ft(total(between(...SEP))),
		check: (r) => {
			period(r, SEP);
			const cat = monthCats(SEP)[0];
			is(r, "categories.0.category", catKey(cat?.key ?? null));
			is(r, "categories.0.spent", ft(cat?.sum ?? 0));
			is(r, "billsLeftOut", ft(150000));
			assert.equal(get(r, "dataFrom"), undefined);
			assert.equal(get(r, "noData"), undefined);
		},
		reply: (r) =>
			`In September (${s(r, "range")}) you spent ${s(r, "spent")}. Most went on ${s(r, "categories.0.category")}: ${s(r, "categories.0.spent")}, and your top shop was ${s(r, "shops.0.shop")}. Next step: compare it with October.`,
	},
	{
		id: 17,
		question: "Am I spending more at Wolt than usual?",
		lang: "en",
		period: { from: LAST30[0], to: LAST30[1] },
		key: ft(total(between(...LAST30).filter((r) => r.shop === "Wolt"))),
		check: (r) => {
			period(r, LAST30);
			const mine = between(...LAST30).filter((x) => x.shop === "Wolt");
			is(r, "focus.what", "Wolt");
			is(r, "focus.spent", ft(total(mine)));
			const usual = usualOf(
				stretchesBefore(LAST30, 30, 3),
				(x) => x.shop === "Wolt",
			);
			is(r, "focus.usual", ft(usual));
			is(r, "focus.vs", vs(total(mine), usual, "usual"));
		},
		reply: (r) =>
			`At ${s(r, "focus.what")} you spent ${s(r, "focus.spent")} in ${s(r, "range")}, which is ${s(r, "focus.vs")} (usual ${s(r, "focus.usual")}). Next step: look at your late ${s(r, "focus.what")} orders.`,
	},
	{
		id: 18,
		question: "What did I spend most on this month?",
		lang: "en",
		period: { from: DEC[0], to: DEC[1] },
		key: ft(total(between(...DEC))),
		check: (r) => {
			period(r, DEC);
			const cat = monthCats(DEC)[0];
			is(r, "categories.0.category", catKey(cat?.key ?? null));
			is(r, "categories.0.spent", ft(cat?.sum ?? 0));
			is(r, "categories.0.share", pct(cat?.sum ?? 0, total(between(...DEC))));
		},
		reply: (r) =>
			`This month so far (${s(r, "range")}) most went on ${s(r, "categories.0.category")}: ${s(r, "categories.0.spent")} of ${s(r, "spent")}. Your top shop is ${s(r, "shops.0.shop")}. Next step: look at ${s(r, "shops.0.shop")}.`,
	},
	{
		id: 19,
		question: "Where did my money go in the last 30 days?",
		lang: "en",
		period: { from: LAST30[0], to: LAST30[1] },
		key: ft(total(between(...LAST30))),
		check: (r) => {
			period(r, LAST30);
			const cats = monthCats(LAST30);
			is(r, "categories.0.category", catKey(cats[0]?.key ?? null));
			is(r, "categories.0.spent", ft(cats[0]?.sum ?? 0));
			is(r, "categories.1.category", catKey(cats[1]?.key ?? null));
			is(r, "categories.1.spent", ft(cats[1]?.sum ?? 0));
			is(r, "shops.0.shop", monthShops(LAST30)[0]?.key);
		},
		reply: (r) =>
			`In ${s(r, "range")} you spent ${s(r, "spent")}. Most went on ${s(r, "categories.0.category")}: ${s(r, "categories.0.spent")}, then ${s(r, "categories.1.category")}: ${s(r, "categories.1.spent")}. Your top shop was ${s(r, "shops.0.shop")}. Next step: look at ${s(r, "biggest.0.shop")} for ${s(r, "biggest.0.amount")}.`,
	},
	{
		id: 20,
		question:
			"What did I spend on transport in November, and at which companies?",
		lang: "en",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(total(between(...NOV).filter((r) => r.category === "transport"))),
		check: (r) => {
			period(r, NOV);
			const rows = between(...NOV).filter((x) => x.category === "transport");
			is(r, "focus.what", "transport");
			is(r, "focus.spent", ft(total(rows)));
			is(r, "focus.purchases", rows.length);
			ranked(rows, (x) => x.shop)
				.slice(0, 3)
				.forEach((shop, i) => {
					is(r, `focus.shops.${i}.shop`, shop.key);
					is(r, `focus.shops.${i}.spent`, ft(shop.sum));
				});
		},
		reply: (r) =>
			`On ${s(r, "focus.what")} in ${s(r, "range")} you spent ${s(r, "focus.spent")}: ${s(r, "focus.shops.0.shop")} ${s(r, "focus.shops.0.spent")}, ${s(r, "focus.shops.1.shop")} ${s(r, "focus.shops.1.spent")} and ${s(r, "focus.shops.2.shop")} ${s(r, "focus.shops.2.spent")}. Next step: look at the ${s(r, "focus.shops.0.shop")} trips.`,
	},
	{
		id: 21,
		question: "Mennyit költöttem novemberben?",
		lang: "hu",
		period: { from: NOV[0], to: NOV[1] },
		key: ft(novTotal()),
		check: (r) => {
			period(r, NOV);
			const top = monthCats(NOV)[0];
			is(r, "categories.0.category", CAT_HU[top?.key ?? ""]);
			is(r, "categories.0.spent", ft(top?.sum ?? 0));
			is(r, "billsLeftOut", ft(total(bills(...NOV))));
		},
		reply: (r) =>
			`${s(r, "range")}: ${s(r, "spent")} ment el ${s(r, "count")} vásárlásra. A legtöbb erre ment: ${s(r, "categories.0.category")}, ${s(r, "categories.0.spent")}, főleg itt: ${s(r, "shops.0.shop")}. Következő lépés: nézd meg a ${s(r, "biggest.0.shop")} vásárlást.`,
	},
	{
		id: 22,
		question: "Mire költöttem a legtöbbet a múlt héten?",
		lang: "hu",
		period: { from: "2026-11-23", to: "2026-11-29" },
		key: ft(total(between("2026-11-23", "2026-11-29"))),
		check: (r) => {
			const wk: [string, string] = ["2026-11-23", "2026-11-29"];
			period(r, wk);
			const top = monthCats(wk)[0];
			is(r, "categories.0.category", CAT_HU[top?.key ?? ""]);
			is(r, "categories.0.spent", ft(top?.sum ?? 0));
			is(r, "shops.0.shop", monthShops(wk)[0]?.key);
		},
		reply: (r) =>
			`${s(r, "range")}: a legtöbb erre ment: ${s(r, "categories.0.category")}, ${s(r, "categories.0.spent")} az összesen ${s(r, "spent")}-ból. A legnagyobb bolt: ${s(r, "shops.0.shop")}. Következő lépés: nézd meg a ${s(r, "shops.0.shop")} vásárlásokat.`,
	},
	{
		id: 23,
		question: "How much did I spend yesterday?",
		lang: "en",
		period: { from: "2026-12-05", to: "2026-12-05" },
		key: ft(total(between("2026-12-05", "2026-12-05"))),
		check: (r) => {
			const rows = between("2026-12-05", "2026-12-05");
			period(r, ["2026-12-05", "2026-12-05"], rows);
			is(r, "kind", "day");
			is(r, "range", "yesterday");
			is(r, "biggest.0.shop", biggestFirst(rows)[0]?.shop);
			is(r, "biggest.0.amount", ft(Number(biggestFirst(rows)[0]?.amount)));
		},
		reply: (r) =>
			`Yesterday you spent ${s(r, "spent")} on ${s(r, "count")} purchases. The biggest was ${s(r, "biggest.0.shop")} for ${s(r, "biggest.0.amount")}. Next step: look at ${s(r, "biggest.0.shop")}.`,
	},
	{
		id: 24,
		question: "Which weekday do I spend the most on?",
		lang: "en",
		period: { from: LAST30[0], to: LAST30[1] },
		key: ft(total(between(...LAST30))),
		check: (r) => {
			period(r, LAST30);
			const byWeekday = ranked(between(...LAST30), (x) => weekdayOf(dayOf(x)));
			byWeekday.slice(0, 3).forEach((w, i) => {
				is(r, `weekdays.${i}.weekday`, WEEKDAYS[w.key]);
				is(r, `weekdays.${i}.spent`, ft(w.sum));
				is(r, `weekdays.${i}.purchases`, w.n);
			});
		},
		reply: (r) =>
			`You spend the most on ${s(r, "weekdays.0.weekday")}s: ${s(r, "weekdays.0.spent")} over ${s(r, "weekdays.0.purchases")} purchases in ${s(r, "range")}, then ${s(r, "weekdays.1.weekday")} with ${s(r, "weekdays.1.spent")}. Next step: look at what you buy at ${s(r, "shops.0.shop")}.`,
	},
	{
		id: 25,
		question: "and in October?",
		history: { question: q5Text, minutesAgo: 1 },
		lang: "en",
		period: { from: OCT[0], to: OCT[1] },
		key: ft(total(between(...OCT).filter((r) => r.category === "delivery"))),
		check: (r) => {
			period(r, OCT);
			const rows = between(...OCT).filter((x) => x.category === "delivery");
			is(r, "focus.what", "food delivery");
			is(r, "focus.spent", ft(total(rows)));
			is(r, "focus.purchases", rows.length);
			is(r, "focus.shops.0.shop", ranked(rows, (x) => x.shop)[0]?.key);
		},
		reply: (r) =>
			`In ${s(r, "range")} you spent ${s(r, "focus.spent")} on ${s(r, "focus.what")} in ${s(r, "focus.purchases")} orders, most at ${s(r, "focus.shops.0.shop")}. Next step: compare it with November.`,
	},
];
