// A period of money in five seconds (#238): where it went, against the
// usual, what was impulse, what came in, and why. Pure: `load.ts` reads the
// database, this only counts. Names stay in here and on the phone; the AI
// sentence (`story.ts`) gets numbers and categories only.
import {
	categoryLabel,
	type ImpulseRow,
	incomeLabel,
	type Money,
	type PeriodBar,
	type PeriodCategory,
	type PeriodDay,
	type PeriodPerson,
	type PeriodRow,
	type PeriodSummary,
	type PeriodUnit,
	type PeriodUsual,
	type PeriodWhy,
	type PurchaseContextKind,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { rangeWords } from "../moosa/lookup";
import { daysBetween, weekdayIndex } from "../score/util";
import {
	againstWords,
	barSpans,
	comparableSpans,
	type Span,
	shortDay,
	spread,
	USUAL_MIN_SAMPLES,
	weeksBefore,
	within,
} from "./dates";

export type PeriodTx = {
	id: string;
	amount: number;
	currency: string;
	title: string;
	category: string | null;
	occurredAt: Date;
	/** Local day and "HH:MM" (null when only the date is real). */
	date: string;
	time: string | null;
	fixed: boolean;
	person: boolean;
	key: string;
	/** #270: paid in cash; it never moved the account. */
	cash?: boolean;
};

export type PeriodIn = {
	id: string;
	amount: number;
	currency: string;
	payer: string | null;
	/** The key "Who's this?" answers are stored under. */
	key: string;
	/** The payer's name as a key, to match a friend paid and paid back. */
	nameKey: string;
	category: string | null;
	occurredAt: Date;
	date: string;
	time: string | null;
	/** A payer whose name reads like a person's. */
	person: boolean;
};

export type DayContext = {
	date: string;
	/** A long day by the user's own calendar, or a deadline today or tomorrow. */
	heavy: boolean;
	deadline: boolean;
	/** One line on the day, no event titles. */
	line: string | null;
};

export type ComputeInput = {
	from: string;
	to: string;
	through: string;
	/** Today's date; its day is still filling up. */
	today?: string;
	unit: PeriodUnit;
	/** The user's first day with any purchase; null with none. */
	dataStart: string | null;
	/** Purchases from the earliest comparable stretch to `to`. */
	txs: PeriodTx[];
	/** Money in for the period. */
	ins: PeriodIn[];
	said: Map<string, PurchaseContextKind | null>;
	/** Purchase id → the pattern it is part of, "long Tuesdays". */
	looks: Map<string, string>;
	days: Map<string, DayContext>;
};

/** Answers that make a purchase "impulse" (D7 in #238). */
export const IMPULSE: ReadonlySet<PurchaseContextKind> = new Set([
	"impulse",
	"rough_day",
]);
const SAID_WORDS: Record<string, string> = {
	impulse: "You said: just wanted it",
	rough_day: "You said: rough day",
};
/** Money in that is only the user's own money moving. */
const OWN = new Set(["own_account"]);
/** Money in that is a friend paying back. */
const BACK = new Set(["paid_back"]);
/** Payments to people that are bills, not friends. */
const BILLS = new Set(["rent", "utilities", "phone", "insurance"]);
/** A late purchase, for "mostly after 21:00". */
const LATE_HOUR = 21;
export const BIGGEST_MAX = 5;
export const IMPULSE_MAX = 12;

const money = (amount: number, currency: string): Money => ({
	amount: Math.max(0, amount).toFixed(2),
	currency,
});
const signed = (amount: number, currency: string) => ({
	...money(Math.abs(amount), currency),
	sign:
		Math.round(amount) === 0
			? ("same" as const)
			: amount > 0
				? ("up" as const)
				: ("down" as const),
});
const fmt = (n: number, currency: string) =>
	formatMoney(Math.round(n), currency);
const sumOf = <T>(xs: T[], f: (x: T) => number) =>
	xs.reduce((a, x) => a + f(x), 0);

function mainCurrency(txs: PeriodTx[], ins: PeriodIn[]): string {
	const n = new Map<string, number>();
	for (const x of [...txs, ...ins])
		n.set(x.currency, (n.get(x.currency) ?? 0) + 1);
	return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "HUF";
}

function txRow(t: PeriodTx, said: ComputeInput["said"]): PeriodRow {
	return {
		id: t.id,
		kind: "purchase",
		title: t.title,
		detail: t.category ? categoryLabel(t.category) : null,
		money: money(t.amount, t.currency),
		date: t.date,
		time: t.time,
		occurredAt: t.occurredAt.toISOString(),
		said: said.get(t.id) ?? null,
		fixed: t.fixed,
		person: t.person,
		key: null,
		unknown: false,
	};
}

function inRow(i: PeriodIn): PeriodRow {
	return {
		id: i.id,
		kind: "in",
		title: i.payer ?? "Someone",
		detail: i.category ? incomeLabel(i.category) : null,
		money: money(i.amount, i.currency),
		date: i.date,
		time: i.time,
		occurredAt: i.occurredAt.toISOString(),
		said: null,
		fixed: false,
		person: i.person,
		key: i.key,
		unknown: i.category === null,
	};
}

const byNewest = (a: { occurredAt: Date }, b: { occurredAt: Date }) =>
	b.occurredAt.getTime() - a.occurredAt.getTime();

type Usual = {
	usual: PeriodUsual;
	/** Category → the spread of its spending over the same stretches. */
	byCategory: Map<string, { low: number; median: number; high: number }>;
};

/** The usual for this period, from the same stretches before it (D5). */
export function usualFor(
	input: Pick<ComputeInput, "from" | "through" | "unit" | "dataStart">,
	everyday: PeriodTx[],
	currency: string,
): Usual | null {
	const { from, through, unit, dataStart } = input;
	const tally = (spans: Span[]) => {
		const totals = spans.map(() => 0);
		const cats = new Map<string, number[]>();
		for (const t of everyday) {
			if (t.currency !== currency) continue;
			const i = spans.findIndex((s) => within(t.date, s));
			if (i < 0) continue;
			totals[i] = (totals[i] ?? 0) + t.amount;
			const key = t.category ?? "other";
			const row = cats.get(key) ?? spans.map(() => 0);
			row[i] = (row[i] ?? 0) + t.amount;
			cats.set(key, row);
		}
		// A stretch with nothing in it at all is a gap in the data, not a usual.
		const active = totals.filter((x) => x > 0).length;
		return { spans, totals, cats, active };
	};
	let basis: PeriodUsual["basis"] = "periods";
	let scale = 1;
	let t = tally(comparableSpans(from, through, unit, dataStart));
	if (t.active < USUAL_MIN_SAMPLES) {
		t = tally(weeksBefore(from, dataStart));
		basis = "weeks";
		scale = (daysBetween(from, through) + 1) / 7;
		if (t.active < USUAL_MIN_SAMPLES) return null;
	}
	const { spans, totals, cats } = t;
	const s = spread(totals.map((x) => x * scale));
	return {
		usual: {
			range: {
				low: money(s.low, currency),
				median: money(s.median, currency),
				high: money(s.high, currency),
			},
			basis,
			samples: spans.length,
			against: againstWords(unit, basis, spans.length, from),
		},
		byCategory: new Map(
			[...cats].map(([k, xs]) => [k, spread(xs.map((x) => x * scale))]),
		),
	};
}

/** A category counts as off its usual only past a few percent of the whole. */
function statusOf(
	spent: number,
	u: { low: number; median: number; high: number },
	total: number,
): PeriodCategory["status"] {
	const margin = Math.max(0.05 * Math.max(total, u.median), 1);
	// Nothing on it in any earlier stretch: new, not "above".
	if (u.high === 0 && spent > 0) return "new";
	if (spent - u.high >= margin) return "above";
	if (u.low - spent >= margin) return "below";
	return "within";
}

const isLate = (t: PeriodTx) =>
	t.time !== null && Number(t.time.slice(0, 2)) >= LATE_HOUR;

/** "4 of 6 on long or deadline days", or "mostly after 21:00", or null. */
function contextWords(
	txs: PeriodTx[],
	days: ComputeInput["days"],
): string | null {
	if (txs.length < 2) return null;
	const heavy = txs.filter((t) => days.get(t.date)?.heavy).length;
	const late = txs.filter(isLate).length;
	const share = (n: number) => n / txs.length;
	if (heavy >= 2 && share(heavy) >= 0.5 && heavy >= late)
		return `${heavy} of ${txs.length} on long or deadline days`;
	if (late >= 2 && share(late) >= 0.5)
		return `${late} of ${txs.length} after ${LATE_HOUR}:00`;
	return null;
}

const plural = (n: number, one: string, many = `${one}s`) =>
	`${n} ${n === 1 ? one : many}`;

const weekdayName = (date: string) =>
	[
		"Monday",
		"Tuesday",
		"Wednesday",
		"Thursday",
		"Friday",
		"Saturday",
		"Sunday",
	][weekdayIndex(date)] as string;

export function computePeriod(input: ComputeInput): PeriodSummary {
	const { from, to, through, unit, said, looks, days } = input;
	const inPeriod = input.txs.filter((t) => t.date >= from && t.date <= to);
	const currency = mainCurrency(inPeriod, input.ins);
	const mine = <T extends { currency: string }>(xs: T[]) =>
		xs.filter((x) => x.currency === currency);
	const everydayAll = input.txs.filter((t) => !t.fixed);
	const everyday = inPeriod.filter((t) => !t.fixed);
	const spent = sumOf(mine(everyday), (t) => t.amount);
	const fixed = sumOf(
		mine(inPeriod.filter((t) => t.fixed && !t.person)),
		(t) => t.amount,
	);
	const realIn = input.ins.filter((i) => !OWN.has(i.category ?? ""));
	const inTotal = sumOf(mine(realIn), (i) => i.amount);

	// The usual and the change against it.
	const u = usualFor(input, everydayAll, currency);
	const median = u ? Number(u.usual.range.median.amount) : null;
	const delta = median === null ? null : signed(spent - median, currency);

	// Bars: per day, or per week past a month.
	const { unit: barUnit, spans } = barSpans(from, to);
	const bars: PeriodBar[] = spans.map((s) => ({
		from: s.from,
		to: s.to,
		label: s.label,
		spent: money(
			sumOf(
				mine(everyday).filter((t) => within(t.date, s)),
				(t) => t.amount,
			),
			currency,
		),
		today: s.from <= through && s.to >= through && through < to,
		future: s.from > through,
		heavy: [...days.values()].some((d) => d.heavy && within(d.date, s)),
	}));

	// Categories, biggest first, each against its usual range.
	const byCat = new Map<string, PeriodTx[]>();
	for (const t of mine(everyday)) {
		const k = t.category ?? "other";
		byCat.set(k, [...(byCat.get(k) ?? []), t]);
	}
	const categories: PeriodCategory[] = [...byCat]
		.map(([category, txs]) => {
			const total = sumOf(txs, (t) => t.amount);
			const range = u?.byCategory.get(category) ?? null;
			const usualRange =
				u && (range || u.usual.samples > 0)
					? (range ?? { low: 0, median: 0, high: 0 })
					: null;
			return {
				category,
				label: categoryLabel(category),
				spent: money(total, currency),
				share: spent > 0 ? Math.min(1, total / spent) : 0,
				count: txs.length,
				usual: usualRange && {
					low: money(usualRange.low, currency),
					median: money(usualRange.median, currency),
					high: money(usualRange.high, currency),
				},
				status: usualRange
					? statusOf(total, usualRange, median ?? spent)
					: null,
			};
		})
		.sort((a, b) => Number(b.spent.amount) - Number(a.spent.amount));

	const biggest = [...everyday]
		.sort((a, b) => b.amount - a.amount)
		.slice(0, BIGGEST_MAX)
		.map((t) => txRow(t, said));

	// Impulse: what the user (or the AI) called it, then what fits a pattern.
	const impulseTx = [...everyday]
		.filter((t) => {
			const k = said.get(t.id);
			return (k && IMPULSE.has(k)) || (!said.has(t.id) && looks.has(t.id));
		})
		.sort(byNewest);
	const impulseRows: ImpulseRow[] = impulseTx.slice(0, IMPULSE_MAX).map((t) => {
		const k = said.get(t.id);
		return k && IMPULSE.has(k)
			? { row: txRow(t, said), source: "said", reason: SAID_WORDS[k] as string }
			: {
					row: txRow(t, said),
					source: "looks",
					reason: `Looks like your ${looks.get(t.id)}`,
				};
	});
	const impulseTotal = sumOf(mine(impulseTx), (t) => t.amount);
	const unanswered = everyday.filter((t) => !said.has(t.id)).length;

	// Money in.
	// By what it is when known ("Salary or wages"), else by who sent it.
	const sources = new Map<string, { n: number; payer: boolean }>();
	for (const i of mine(realIn)) {
		const payer = !i.category;
		const label = i.category ? incomeLabel(i.category) : (i.payer ?? "Someone");
		const s = sources.get(label) ?? { n: 0, payer };
		sources.set(label, { n: s.n + i.amount, payer });
	}
	const bySource = [...sources]
		.sort((a, b) => b[1].n - a[1].n)
		.map(([label, x]) => ({
			label,
			money: money(x.n, currency),
			payer: x.payer,
		}));

	// Friends: paid to people, and paid back by them (D8).
	const people = new Map<
		string,
		{ name: string; sent: number; back: number }
	>();
	const person = (key: string, name: string) => {
		const p = people.get(key) ?? { name, sent: 0, back: 0 };
		people.set(key, p);
		return p;
	};
	for (const t of mine(inPeriod))
		if (t.person && !BILLS.has(t.category ?? ""))
			person(t.key, t.title).sent += t.amount;
	// Back: what the user called "paid back", or an unsorted payment from
	// someone they paid in this same stretch (a split settled).
	const paid = new Set(inPeriod.filter((t) => t.person).map((t) => t.key));
	for (const i of mine(realIn))
		if (
			BACK.has(i.category ?? "") ||
			(i.category === null && i.person && paid.has(i.nameKey))
		)
			person(i.person ? i.nameKey : i.key, i.payer ?? "Someone").back +=
				i.amount;
	const sent = sumOf([...people.values()], (p) => p.sent);
	const back = sumOf([...people.values()], (p) => p.back);
	const friendsPeople: PeriodPerson[] = [...people]
		.sort((a, b) => b[1].sent + b[1].back - (a[1].sent + a[1].back))
		.map(([key, p]) => ({
			key,
			name: p.name,
			sent: money(p.sent, currency),
			back: money(p.back, currency),
		}));

	// Days, newest first, with only the days that have something on them.
	const dayRows = new Map<string, PeriodRow[]>();
	for (const t of inPeriod)
		dayRows.set(t.date, [...(dayRows.get(t.date) ?? []), txRow(t, said)]);
	for (const i of input.ins)
		dayRows.set(i.date, [...(dayRows.get(i.date) ?? []), inRow(i)]);
	const periodDays: PeriodDay[] = [...dayRows]
		.sort((a, b) => (a[0] < b[0] ? 1 : -1))
		.map(([date, rows]) => ({
			date,
			spent: money(
				sumOf(
					rows.filter(
						(r) =>
							r.kind === "purchase" &&
							!r.fixed &&
							r.money.currency === currency,
					),
					(r) => Number(r.money.amount),
				),
				currency,
			),
			in: money(
				sumOf(
					rows.filter(
						(r) =>
							r.kind === "in" &&
							r.money.currency === currency &&
							!OWN.has(input.ins.find((i) => i.id === r.id)?.category ?? ""),
					),
					(r) => Number(r.money.amount),
				),
				currency,
			),
			context: days.get(date)?.line ?? null,
			rows: rows.sort(
				(a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt),
			),
		}));

	const label = rangeWords(from, to);
	const why = whyLines({
		currency,
		spent,
		median,
		usual: u?.usual ?? null,
		everyday: mine(everyday),
		categories,
		catTxs: byCat,
		impulseTx: mine(impulseTx),
		impulseTotal,
		unanswered,
		bySource,
		sent,
		back,
		days,
		said,
		from,
		to,
		through,
		today: input.today ?? null,
	});

	return {
		from,
		to,
		through,
		unit,
		label,
		currency,
		spent: money(spent, currency),
		fixed: money(fixed, currency),
		in: money(inTotal, currency),
		purchases: everyday.length,
		usual: u?.usual ?? null,
		delta,
		bars,
		barUnit,
		categories,
		biggest,
		impulse: {
			total: money(impulseTotal, currency),
			rows: impulseRows,
			unanswered,
		},
		moneyIn: {
			rows: [...input.ins].sort(byNewest).map(inRow),
			bySource,
		},
		friends: {
			sent: money(sent, currency),
			back: money(back, currency),
			net: signed(back - sent, currency),
			people: friendsPeople,
		},
		days: periodDays,
		why,
		ask: `Explain ${label}`,
	};
}

type WhyInput = {
	currency: string;
	spent: number;
	median: number | null;
	usual: PeriodUsual | null;
	everyday: PeriodTx[];
	categories: PeriodCategory[];
	catTxs: Map<string, PeriodTx[]>;
	impulseTx: PeriodTx[];
	impulseTotal: number;
	unanswered: number;
	bySource: { label: string; money: Money; payer: boolean }[];
	sent: number;
	back: number;
	days: ComputeInput["days"];
	said: ComputeInput["said"];
	from: string;
	to: string;
	through: string;
	/** Today, when the period reaches it: its spending isn't all in yet. */
	today: string | null;
};

/** Days that differ from the usual enough to say so: 10 % and 1 000 Ft. */
const meaningful = (diff: number, base: number) =>
	Math.abs(diff) >= Math.max(0.1 * base, 1000);

/**
 * ", mostly IKEA (41 990 Ft, planned)" when one purchase is most of a
 * category's jump. Never a person's name.
 */
function mostly(txs: PeriodTx[], total: number, w: WhyInput): string | null {
	const top = [...txs].sort((a, b) => b.amount - a.amount)[0];
	if (!top || top.person || total <= 0 || top.amount / total < 0.4) return null;
	const said = w.said.get(top.id);
	const note = said ? `, ${SAID_SHORT[said]}` : "";
	return `, mostly ${top.title} (${fmt(top.amount, w.currency)}${note})`;
}

const SAID_SHORT: Record<PurchaseContextKind, string> = {
	planned: "planned",
	needed: "needed",
	treat: "a treat",
	impulse: "an impulse",
	rough_day: "a rough day",
};

export function whyLines(w: WhyInput): PeriodWhy {
	const m = (n: number) => fmt(n, w.currency);

	// Days: long and deadline days against the rest.
	const perDay = new Map<string, number>();
	for (const t of w.everyday)
		perDay.set(t.date, (perDay.get(t.date) ?? 0) + t.amount);
	// Today is left out: its spending isn't all in yet.
	const known = [...w.days.values()].filter((d) =>
		w.today === w.through ? d.date < w.through : d.date <= w.through,
	);
	const heavyDays = known.filter((d) => d.heavy);
	const lightDays = known.filter((d) => !d.heavy);
	let days: string | null = null;
	if (heavyDays.length >= 2 && lightDays.length >= 2) {
		const avg = (ds: typeof known) =>
			sumOf(ds, (d) => perDay.get(d.date) ?? 0) / ds.length;
		const heavy = avg(heavyDays);
		const light = avg(lightDays);
		if (light > 0 && heavy / light >= 1.3)
			days = `On your ${plural(heavyDays.length, "long or deadline day")} you spent ${m(heavy)} a day, ${(heavy / light).toFixed(1)}× your other days.`;
		else if (heavy > 0 && light / Math.max(heavy, 1) >= 1.3)
			days = `Busy days didn't push you to spend: ${m(heavy)} a day on them, ${m(light)} on lighter days.`;
	}
	if (!days && perDay.size >= 2) {
		const [date, top] = [...perDay].sort((a, b) => b[1] - a[1])[0] as [
			string,
			number,
		];
		const ctx = w.days.get(date);
		const why = ctx?.deadline
			? ", with a deadline close"
			: ctx?.heavy
				? ", a long day"
				: "";
		days = `Your biggest day was ${weekdayName(date)} ${shortDay(date)}: ${m(top)}${why}.`;
	}

	// Categories: the one furthest above its usual, and what was around it.
	const above = w.categories
		.filter((c) => c.status === "above" && c.usual)
		.map((c) => ({
			c,
			diff: Number(c.spent.amount) - Number(c.usual?.high.amount),
		}))
		.sort((a, b) => b.diff - a.diff)[0];
	const below = w.categories
		.filter((c) => c.status === "below" && c.usual)
		.map((c) => ({
			c,
			diff: Number(c.usual?.low.amount) - Number(c.spent.amount),
		}))
		.sort((a, b) => b.diff - a.diff)[0];
	const fresh = w.categories.find((c) => c.status === "new" && c.share >= 0.1);
	let categories: string | null = null;
	if (above) {
		const txs = w.catTxs.get(above.c.category) ?? [];
		const ctx = contextWords(txs, w.days);
		const lead = mostly(txs, Number(above.c.spent.amount), w);
		categories = `${above.c.label} ran ${m(above.diff)} past your usual${lead ?? (ctx ? `, ${ctx}` : "")}.`;
	} else if (fresh)
		categories = `${fresh.label} is new this time: ${m(Number(fresh.spent.amount))}, none in ${w.usual?.against ?? "the weeks before"}.`;
	else if (below)
		categories = `${below.c.label} came in ${m(below.diff)} under your usual.`;
	else if (w.categories[0] && w.spent > 0) {
		const top = w.categories[0];
		const ctx = contextWords(w.catTxs.get(top.category) ?? [], w.days);
		categories = `${top.label} took the most, ${Math.round(top.share * 100)} %${ctx ? `, ${ctx}` : ""}.`;
	}

	// Impulse.
	let impulse: string | null = null;
	if (w.impulseTx.length) {
		const ctx = contextWords(w.impulseTx, w.days);
		impulse = ctx
			? `${plural(w.impulseTx.length, "unplanned buy")} for ${m(w.impulseTotal)}: ${ctx}.`
			: `${plural(w.impulseTx.length, "unplanned buy")} for ${m(w.impulseTotal)}, ${Math.round((w.impulseTotal / Math.max(w.spent, 1)) * 100)} % of what you spent.`;
	} else if (w.unanswered > 0)
		impulse =
			"Nothing you marked as impulse, and nothing that fits one of your patterns.";

	// Money in.
	const total = sumOf(w.bySource, (s) => Number(s.money.amount));
	const first = w.bySource[0];
	const what = (x: { label: string; payer: boolean }) =>
		/^from /i.test(x.label)
			? `from ${x.label.slice(5).toLowerCase()}`
			: x.payer
				? `from ${x.label}`
				: `as ${x.label.toLowerCase()}`;
	const moneyIn =
		first && total > 0
			? w.bySource.length === 1
				? `All of it came ${what(first)}.`
				: `The most came ${what(first)}: ${m(Number(first.money.amount))} of ${m(total)}.`
			: null;

	// Friends.
	let friends: string | null = null;
	if (w.sent > 0 || w.back > 0) {
		const net = w.back - w.sent;
		friends =
			Math.round(net) === 0
				? "You and your friends are square for this stretch."
				: net > 0
					? `Friends paid back ${m(net)} more than you sent them.`
					: w.back > 0
						? `You covered ${m(-net)} more for friends than came back.`
						: `You sent friends ${m(w.sent)}; nothing came back yet.`;
	}

	// Headline: the screen's hero already says how much and against what,
	// so the headline leads with why: the clearest reason, then the next.
	let headline = `${m(w.spent)} on everyday spending`;
	if (w.median !== null && w.usual) {
		const diff = w.spent - w.median;
		headline += meaningful(diff, w.median)
			? `, ${m(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${w.usual.against}.`
			: `, about the same as ${w.usual.against}.`;
	} else headline += ".";
	const reasons = [above ? categories : null, days, above ? null : categories]
		.filter((r): r is string => Boolean(r))
		.slice(0, 2);
	if (reasons.length) headline = reasons.join(" ");

	return { headline, days, categories, impulse, moneyIn, friends };
}
