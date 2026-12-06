import {
	categoryWords,
	MOOSA_QUESTION_MAX,
	type PurchaseContextKind,
} from "@moosa/shared";
import { localDay, localTime } from "../import/values";
import { formatMoney } from "../money";
import { addDays, daysBetween, weekdayIndex } from "../score/util";
import { rangeWords } from "./lookup";
import {
	type AskedPeriod,
	defaultPeriod,
	earlierLike,
	isFollowUp,
	type Lang,
	type Period,
	periodFromWords,
	usualBasis,
} from "./period";
import { dayLabel } from "./purchases";

/**
 * #224: a period's money worked out in code: totals, categories, shops, the
 * biggest and the impulse-like purchases, usual, a comparison, the busiest
 * days with their context, what the user labelled. The model only words it,
 * so every number it may say is already here, formatted.
 */

export type ReportRow = {
	id: string;
	amount: string;
	currency: string;
	/** Shop name as Moosa cleaned it, "Bank transfer" for a person, or null. */
	shop: string | null;
	category: string | null;
	occurredAt: Date;
	dateOnly: boolean;
	/** Rent and bills: left out of spending. */
	fixedCost: boolean;
	/** The user's answer about what was behind it. */
	said?: PurchaseContextKind | null;
	/** The user's own words for this payee (#231 boundary: words, never a name). */
	label?: string | null;
	/** A habit Moosa noticed that the user has not marked as fine. */
	pattern?: string | null;
};

export type DayFacts = {
	hoursBooked?: number;
	longDay?: boolean;
	deadline?: boolean;
	trained?: boolean;
	feel?: string;
	tags?: string[];
	special?: string;
	score?: number;
	reasons?: string[];
};

export type ReportData = {
	/** Every purchase from the earliest needed day to today. */
	rows: ReportRow[];
	/** The first day with any purchase; null with none at all. */
	firstDay: string | null;
	days: Map<string, DayFacts>;
	/** Trips, birthdays and the like from the calendar (calendar switch on). */
	specialDays: { kind: string; from: string; to: string }[];
};

export type Focus =
	| { what: "category"; key: string }
	| { what: "shop"; name: string }
	| { what: "label"; label: string };

const HU_CATEGORY: Record<string, string> = {
	fast_food: "gyorskaja",
	delivery: "ételrendelés",
	restaurant: "étterem",
	groceries: "bevásárlás",
	coffee: "kávé",
	bars: "bárok",
	transport: "közlekedés",
	shopping: "vásárlás",
	entertainment: "szórakozás",
	fitness: "sport",
	other: "egyéb",
};

const catName = (key: string | null, lang: Lang) =>
	key === null
		? lang === "hu"
			? "kategória nélkül"
			: "uncategorised"
		: lang === "hu"
			? (HU_CATEGORY[key] ?? categoryWords(key))
			: categoryWords(key);

const money = (n: number, currency: string) => formatMoney(n, currency);
const pct = (part: number, whole: number) =>
	`${whole > 0 ? Math.round((part / whole) * 100) : 0}%`;

const dayOf = (r: ReportRow) => localDay(r.occurredAt);
const within = (r: ReportRow, p: Period) => {
	const d = dayOf(r);
	return d >= p.from && d <= p.to;
};

const sum = (rows: ReportRow[]) =>
	rows.reduce((s, r) => s + Number(r.amount), 0);

function mainCurrency(rows: ReportRow[]): string {
	const n = new Map<string, number>();
	for (const r of rows) n.set(r.currency, (n.get(r.currency) ?? 0) + 1);
	return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "HUF";
}

function groupBy<K>(rows: ReportRow[], key: (r: ReportRow) => K) {
	const m = new Map<K, ReportRow[]>();
	for (const r of rows) {
		const k = key(r);
		const list = m.get(k);
		if (list) list.push(r);
		else m.set(k, [r]);
	}
	return [...m].sort((a, b) => sum(b[1]) - sum(a[1]));
}

const median = (xs: number[]) => {
	if (xs.length === 0) return 0;
	const s = [...xs].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2
		? (s[mid] as number)
		: ((s[mid - 1] as number) + (s[mid] as number)) / 2;
};

const SAID_WORDS: Record<Lang, Partial<Record<PurchaseContextKind, string>>> = {
	en: {
		impulse: "you said you just wanted it",
		treat: "you called it a treat",
		rough_day: "you said it was a rough day",
	},
	hu: {
		impulse: "azt mondtad, csak megkívántad",
		treat: "jutalomnak szántad",
		rough_day: "azt mondtad, nehéz napod volt",
	},
};

/** How strongly a purchase looks like an impulse buy, and why (D3). */
function impulseSignals(
	r: ReportRow,
	ctx: {
		lang: Lang;
		sameDayAtShop: number;
		usualOfCategory: number;
		categoryCount: number;
		currency: string;
	},
): { score: number; why: string[]; yourWords: boolean } {
	if (r.said === "planned" || r.said === "needed")
		return { score: 0, why: [], yourWords: true };
	const hu = ctx.lang === "hu";
	const why: string[] = [];
	let score = 0;
	let yourWords = false;
	const said = r.said ? SAID_WORDS[ctx.lang][r.said] : undefined;
	if (said) {
		why.push(said);
		score += r.said === "impulse" ? 3 : 2;
		yourWords = true;
	}
	if (r.pattern) {
		why.push(
			hu
				? `egy szokásod része, amit Moosa észrevett: ${r.pattern}`
				: `part of a habit Moosa noticed: ${r.pattern}`,
		);
		score += 2;
	}
	if (!r.dateOnly) {
		const t = localTime(r.occurredAt);
		const h = Number(t.slice(0, 2));
		if (h >= 22 || h < 5) {
			why.push(hu ? `késő este (${t})` : `late at night (${t})`);
			score += 1;
		}
	}
	if (ctx.sameDayAtShop >= 2 && r.shop && r.shop !== "Bank transfer") {
		why.push(
			hu
				? `aznap ${ctx.sameDayAtShop}. alkalommal itt: ${r.shop}`
				: `${ctx.sameDayAtShop} times at ${r.shop} that day`,
		);
		score += 1;
	}
	if (
		ctx.categoryCount >= 4 &&
		ctx.usualOfCategory > 0 &&
		Number(r.amount) >= 2 * ctx.usualOfCategory
	) {
		const usual = money(ctx.usualOfCategory, ctx.currency);
		why.push(
			hu
				? `jóval több, mint egy szokásos ${catName(r.category, "hu")} (általában ${usual})`
				: `much more than your usual ${catName(r.category, "en")} purchase (usually ${usual})`,
		);
		score += 1;
	}
	if (
		score > 0 &&
		["delivery", "fast_food", "shopping", "bars"].includes(r.category ?? "")
	)
		score += 0.5;
	return { score, why, yourWords };
}

export type Report = Record<string, unknown> & {
	range: string;
	count: number;
	spent?: string;
};

type BuildOpts = {
	today: string;
	lang: Lang;
	refFor: (r: ReportRow) => string;
	focus?: Focus | null;
	/** With the calendar switch off, the calendar's day facts stay out. */
	calendar?: boolean;
};

function dayContext(f: DayFacts | undefined, calendar: boolean) {
	if (!f) return undefined;
	const out: Record<string, unknown> = {};
	if (calendar) {
		if (f.hoursBooked) out.hoursBooked = f.hoursBooked;
		if (f.longDay) out.longDay = true;
		if (f.deadline) out.deadlineNear = true;
		if (f.special) out.special = f.special;
	}
	if (f.trained) out.trained = true;
	if (f.feel) out.feel = f.feel;
	if (f.tags?.length) out.tags = f.tags;
	if (f.score !== undefined) out.score = f.score;
	// A score reason can name the calendar ("Booked until 19:00").
	if (calendar && f.reasons?.length) out.scoreReasons = f.reasons;
	return Object.keys(out).length ? out : undefined;
}

function vsWords(
	now: number,
	before: number,
	currency: string,
	lang: Lang,
	than: string,
): string {
	const diff = now - before;
	if (
		(before > 0 && Math.abs(diff) < before * 0.1) ||
		(now === 0 && before === 0)
	)
		return lang === "hu"
			? `nagyjából annyi, mint ${than}`
			: `about the same as ${than}`;
	const d = money(Math.abs(diff), currency);
	if (lang === "hu")
		return diff > 0
			? `${d}-tal több, mint ${than}`
			: `${d}-tal kevesebb, mint ${than}`;
	return diff > 0 ? `${d} more than ${than}` : `${d} less than ${than}`;
}

const periodName = (p: Period, today: string, lang: Lang) => {
	if (p.kind === "day") {
		const label = dayLabel(p.from, today);
		if (lang === "hu")
			return label === "today"
				? "ma"
				: label === "yesterday"
					? "tegnap"
					: rangeWords(p.from, p.to);
		return label;
	}
	// Another year is named, so "November 2025" never reads as this one.
	const year = today.slice(0, 4);
	const words = rangeWords(p.from, p.to);
	if (p.from.slice(0, 4) === year && p.to.slice(0, 4) === year) return words;
	return p.from.slice(0, 4) === p.to.slice(0, 4)
		? `${words} ${p.to.slice(0, 4)}`
		: `${rangeWords(p.from, p.from)} ${p.from.slice(0, 4)} – ${rangeWords(p.to, p.to)} ${p.to.slice(0, 4)}`;
};

/** The period's money in facts, ready for the model and the template. */
export function buildReport(
	asked: AskedPeriod,
	data: ReportData,
	o: BuildOpts,
): Report {
	const { today, lang } = o;
	const calendar = o.calendar !== false;
	const range = periodName(asked, today, lang);
	// A habit's situation can come from the calendar ("long Fridays").
	const all = data.rows
		.filter((r) => !r.fixedCost)
		.map((r) => (calendar || !r.pattern ? r : { ...r, pattern: null }));
	const inPeriod = all.filter((r) => within(r, asked));
	const bills = data.rows.filter((r) => r.fixedCost && within(r, asked));
	const currency = mainCurrency(inPeriod.length ? inPeriod : all);
	const main = inPeriod.filter((r) => r.currency === currency);
	const others = groupBy(
		inPeriod.filter((r) => r.currency !== currency),
		(r) => r.currency,
	).map(([cur, rows]) => `${money(sum(rows), cur)} (${rows.length})`);
	const total = sum(main);
	const report: Report = {
		range,
		kind: asked.kind,
		from: asked.from,
		to: asked.to,
		...(asked.partial && { soFar: true }),
		count: main.length,
	};
	if (data.firstDay === null || asked.to < data.firstDay) {
		report.noData =
			data.firstDay === null
				? lang === "hu"
					? "még nincs egy vásárlásod sem"
					: "no purchases yet"
				: lang === "hu"
					? `a vásárlásaid ${rangeWords(data.firstDay, data.firstDay)}-tól vannak meg`
					: `your purchases start on ${rangeWords(data.firstDay, data.firstDay)}`;
		return report;
	}
	if (asked.from < data.firstDay)
		report.dataFrom =
			lang === "hu"
				? `a vásárlásaid ${rangeWords(data.firstDay, data.firstDay)}-tól vannak meg`
				: `your purchases start on ${rangeWords(data.firstDay, data.firstDay)}`;
	report.spent = money(total, currency);
	if (bills.length)
		report.billsLeftOut = money(
			sum(bills.filter((r) => r.currency === currency)),
			currency,
		);
	if (others.length) report.otherCurrencies = others;

	const categories = groupBy(main, (r) => r.category);
	report.categories = categories.slice(0, 6).map(([key, rows]) => ({
		category: catName(key, lang),
		spent: money(sum(rows), currency),
		share: pct(sum(rows), total),
		purchases: rows.length,
	}));
	const shops = groupBy(
		main.filter((r) => r.shop && r.shop !== "Bank transfer"),
		(r) => r.shop as string,
	);
	report.shops = shops.slice(0, 6).map(([shop, rows]) => ({
		shop,
		spent: money(sum(rows), currency),
		purchases: rows.length,
	}));

	const line = (r: ReportRow) => ({
		ref: o.refFor(r),
		day: dayLabel(dayOf(r), today),
		...(r.dateOnly ? {} : { time: localTime(r.occurredAt) }),
		shop: r.shop,
		category: r.category === null ? null : catName(r.category, lang),
		amount: money(Number(r.amount), r.currency),
		...(r.said ? { said: r.said } : {}),
		...(r.label ? { label: r.label } : {}),
	});

	report.biggest = [...main]
		.sort((a, b) => Number(b.amount) - Number(a.amount))
		.slice(0, 5)
		.map(line);

	// Impulse-like (D3): the user's own answers first, then habits, then signals.
	const history = all.filter((r) => r.currency === currency);
	const usualBy = new Map(
		groupBy(history, (r) => r.category).map(([k, rows]) => [
			k,
			{ median: median(rows.map((r) => Number(r.amount))), n: rows.length },
		]),
	);
	const perShopDay = new Map<string, number>();
	for (const r of main)
		if (r.shop) {
			const k = `${dayOf(r)}|${r.shop}`;
			perShopDay.set(k, (perShopDay.get(k) ?? 0) + 1);
		}
	const impulse = main
		.map((r) => ({
			r,
			s: impulseSignals(r, {
				lang,
				sameDayAtShop: r.shop
					? (perShopDay.get(`${dayOf(r)}|${r.shop}`) ?? 0)
					: 0,
				usualOfCategory: usualBy.get(r.category)?.median ?? 0,
				categoryCount: usualBy.get(r.category)?.n ?? 0,
				currency,
			}),
		}))
		.filter((x) => x.s.score >= 1)
		.sort(
			(a, b) =>
				b.s.score - a.s.score || Number(b.r.amount) - Number(a.r.amount),
		);
	report.impulse = impulse.slice(0, 5).map(({ r, s }) => ({
		...line(r),
		why: s.why,
		...(s.yourWords ? { yourAnswer: true } : { looksLike: true }),
	}));
	if (impulse.length) {
		const rows = impulse.map((x) => x.r);
		report.impulseTotal = money(sum(rows), currency);
		report.impulseCount = rows.length;
	}
	const answered = main.filter((r) => r.said).length;
	report.youAnswered = answered;

	// Usual (D7): the same stretch before, only where there is data.
	const earlier = earlierLike(asked).filter(
		(p) => data.firstDay !== null && p.from >= data.firstDay,
	);
	if (earlier.length >= 2) {
		const totals = earlier.map((p) => sum(history.filter((r) => within(r, p))));
		const avg = totals.reduce((a, b) => a + b, 0) / earlier.length;
		const basis = usualBasis(asked, earlier.length, lang);
		const than = lang === "hu" ? "a szokásos" : "usual";
		report.usual = {
			basis,
			...(asked.partial && {
				sameDays:
					lang === "hu"
						? "ugyanazokat a napokat nézve"
						: "the same days of each",
			}),
			spent: money(avg, currency),
			vs: vsWords(total, avg, currency, lang, than),
			categories: categories.slice(0, 5).map(([key, rows]) => {
				const avgCat =
					earlier
						.map((p) =>
							sum(history.filter((r) => r.category === key && within(r, p))),
						)
						.reduce((a, b) => a + b, 0) / earlier.length;
				return {
					category: catName(key, lang),
					usual: money(avgCat, currency),
					vs: vsWords(sum(rows), avgCat, currency, lang, than),
				};
			}),
		};
	} else if (asked.kind !== "year") {
		report.noUsualYet =
			lang === "hu"
				? "még nincs elég korábbi adat a szokásoshoz"
				: "not enough earlier data for a usual yet";
	}

	// A comparison the question asked for.
	if (asked.compare) {
		const c = asked.compare;
		const cRows = history.filter((r) => within(r, c));
		const cTotal = sum(cRows);
		const cName = periodName(c, today, lang);
		const cats = groupBy([...main, ...cRows], (r) => r.category).slice(0, 5);
		report.compare = {
			range: cName,
			spent: money(cTotal, currency),
			purchases: cRows.length,
			vs: vsWords(total, cTotal, currency, lang, cName),
			categories: cats.map(([key]) => {
				const a = sum(main.filter((r) => r.category === key));
				const b = sum(cRows.filter((r) => r.category === key));
				return {
					category: catName(key, lang),
					asked: money(a, currency),
					compared: money(b, currency),
					vs: vsWords(a, b, currency, lang, cName),
				};
			}),
		};
	}

	// The busiest days, with what was going on (D5).
	const byDay = groupBy(main, dayOf);
	const dayFacts = (date: string, rows: ReportRow[]) => {
		const top = [...rows].sort(
			(a, b) => Number(b.amount) - Number(a.amount),
		)[0];
		return {
			day: dayLabel(date, today),
			date: rangeWords(date, date),
			spent: money(sum(rows), currency),
			purchases: rows.length,
			...(top && {
				top: `${top.shop ?? catName(top.category, lang)} ${money(Number(top.amount), top.currency)}`,
			}),
			...(dayContext(data.days.get(date), calendar) && {
				context: dayContext(data.days.get(date), calendar),
			}),
		};
	};
	if (asked.kind === "day") {
		const f = dayContext(data.days.get(asked.from), calendar);
		if (f) report.context = f;
	} else {
		report.busiestDays = byDay
			.slice(0, 5)
			.map(([date, rows]) => dayFacts(date, rows));
		const days = daysBetween(asked.from, asked.to) + 1;
		if (byDay.length >= 3)
			report.usualDay = money(
				median(byDay.map(([, rows]) => sum(rows))),
				currency,
			);
		if (days >= 14) {
			const names =
				lang === "hu"
					? [
							"hétfő",
							"kedd",
							"szerda",
							"csütörtök",
							"péntek",
							"szombat",
							"vasárnap",
						]
					: [
							"Monday",
							"Tuesday",
							"Wednesday",
							"Thursday",
							"Friday",
							"Saturday",
							"Sunday",
						];
			report.weekdays = groupBy(main, (r) => weekdayIndex(dayOf(r)))
				.slice(0, 3)
				.map(([i, rows]) => ({
					weekday: names[i],
					spent: money(sum(rows), currency),
					purchases: rows.length,
				}));
		}
	}

	// What the user labelled, and calendar trips (D6).
	const labelled = groupBy(
		main.filter((r) => r.label),
		(r) => r.label as string,
	);
	if (labelled.length)
		report.labelled = labelled.slice(0, 5).map(([label, rows]) => ({
			label,
			spent: money(sum(rows), currency),
			purchases: rows.length,
		}));
	const special = calendar
		? data.specialDays.filter((s) => s.to >= asked.from && s.from <= asked.to)
		: [];
	if (special.length)
		report.specialDays = special.slice(0, 5).map((s) => {
			// The whole trip, even when the question asks about one day of it.
			const rows = history.filter(
				(r) => dayOf(r) >= s.from && dayOf(r) <= s.to,
			);
			return {
				kind: s.kind,
				days: rangeWords(s.from, s.to),
				spent: money(sum(rows), currency),
				purchases: rows.length,
			};
		});

	// What the question is about, narrowed (category, shop or label).
	if (o.focus) {
		const pick = (r: ReportRow) =>
			o.focus?.what === "category"
				? r.category === o.focus.key
				: o.focus?.what === "shop"
					? (r.shop ?? "").toLowerCase() === o.focus.name.toLowerCase()
					: r.label === (o.focus as { label: string }).label;
		const rows = main.filter(pick);
		const what =
			o.focus.what === "category"
				? catName(o.focus.key, lang)
				: o.focus.what === "shop"
					? o.focus.name
					: o.focus.label;
		const focus: Record<string, unknown> = {
			what,
			spent: money(sum(rows), currency),
			purchases: rows.length,
			share: pct(sum(rows), total),
			shops: groupBy(
				rows.filter((r) => r.shop && r.shop !== "Bank transfer"),
				(r) => r.shop as string,
			)
				.slice(0, 5)
				.map(([shop, list]) => ({
					shop,
					spent: money(sum(list), currency),
					purchases: list.length,
				})),
			rows: [...rows]
				.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
				.slice(0, 25)
				.map(line),
		};
		if (earlier.length >= 2) {
			const avg =
				earlier
					.map((p) => sum(history.filter((r) => pick(r) && within(r, p))))
					.reduce((a, b) => a + b, 0) / earlier.length;
			focus.usual = money(avg, currency);
			focus.vs = vsWords(
				sum(rows),
				avg,
				currency,
				lang,
				lang === "hu" ? "a szokásos" : "usual",
			);
		}
		report.focus = focus;
	}

	// The purchases themselves, for a week or less; a narrowed question has
	// them in focus. Longer lists made the model too slow live (#224).
	if (!o.focus && daysBetween(asked.from, asked.to) < 7) {
		const shown =
			main.length <= 40
				? [...main].sort(
						(a, b) => b.occurredAt.getTime() - a.occurredAt.getTime(),
					)
				: [...main]
						.sort((a, b) => Number(b.amount) - Number(a.amount))
						.slice(0, 40);
		report.purchasesList = shown.map(line);
		if (main.length > 40)
			report.purchasesShown =
				lang === "hu"
					? `a ${main.length} vásárlásból a 40 legnagyobb`
					: `the 40 biggest of ${main.length}`;
	}
	return report;
}

// ---------------------------------------------------------------------------
// What the question is about, read in code.

const CATEGORY_WORDS: [RegExp, string][] = [
	[/\b(fast ?food|burgers?|gyorskaj\w*)\b/, "fast_food"],
	[
		/\b(deliver\w*|take ?(away|out)|order(ing)? in|kiszallit\w*|hazhozszallit\w*|etelrendel\w*|rendel(es|esek|tem)\w*)\b/,
		"delivery",
	],
	[
		/\b(restaurants?|eating out|dining|ettere?m\w*|ettermek\w*)\b/,
		"restaurant",
	],
	[/\b(grocer\w*|supermarkets?|elelmiszer\w*|bevasarlas\w*)\b/, "groceries"],
	[/\b(coffees?|cafes?|kave\w*)\b/, "coffee"],
	[
		/\b(bars?|drinks?|drinking|pubs?|alcohol|pia\w*|kocsm\w*|sor(ok|re|ozes)\w*)\b/,
		"bars",
	],
	[/\b(transport\w*|taxis?|commut\w*|kozlekedes\w*|taxi\w*)\b/, "transport"],
	[/\b(shopping|clothes|clothing|ruha\w*)\b/, "shopping"],
	[/\b(entertainment|cinema|movies?|szorakozas\w*|mozi\w*)\b/, "entertainment"],
	[/\b(gym|fitness|sports?|edzoterem\w*|konditerem\w*)\b/, "fitness"],
];

const LABEL_STOP = new Set([
	"my",
	"the",
	"our",
	"for",
	"with",
	"and",
	"from",
	"half",
	"part",
	"share",
	"going",
	"were",
	"are",
	"was",
	"his",
	"her",
	"their",
	"that",
	"this",
	"what",
	"how",
	"much",
	"spent",
	"spend",
	"money",
	"months",
	"month",
	"week",
	"weeks",
	"past",
	"last",
	"couple",
]);

const foldText = (s: string) =>
	s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** A category, a shop or a label the question names. */
export function focusIn(question: string, rows: ReportRow[]): Focus | null {
	const q = foldText(question);
	const qWords = q.match(/[a-z0-9]+/g) ?? [];
	// The user's own labels first: they are the most specific.
	const labels = [
		...new Set(rows.map((r) => r.label).filter(Boolean)),
	] as string[];
	for (const label of labels) {
		const words = (foldText(label).match(/[a-z]{3,}/g) ?? []).filter(
			(w) => !LABEL_STOP.has(w),
		);
		if (
			words.some((w) =>
				qWords.some(
					(x) => x.startsWith(w) || (x.length >= 4 && w.startsWith(x)),
				),
			)
		)
			return { what: "label", label };
	}
	const shops = [
		...new Set(
			rows
				.map((r) => r.shop)
				.filter((s): s is string => Boolean(s) && s !== "Bank transfer"),
		),
	].sort((a, b) => b.length - a.length);
	for (const shop of shops) {
		const s = foldText(shop);
		if (
			s.length >= 3 &&
			new RegExp(`\\b${s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(q)
		)
			return { what: "shop", name: shop };
	}
	for (const [re, key] of CATEGORY_WORDS)
		if (re.test(q)) return { what: "category", key };
	return null;
}

const ADVICE =
	/\b(invest\w*|stocks?|shares|crypto\w*|bitcoin|loans?|mortgage|credit cards?|insurance|befektet\w*|hitel\w*|kolcson\w*|reszveny\w*|kripto\w*|biztositas\w*)\b/;

/** Asks for advice or what to do ("should I buy…", investing, loans). */
export function adviceLike(question: string): boolean {
	const q = foldText(question);
	return (
		ADVICE.test(q) ||
		/\b(should i|what should i|which .* should i|is it worth|worth it|recommend\w*|erdemes|ajanl\w*|vegyem|vegyek)\b/.test(
			q,
		)
	);
}

/**
 * #224: the question is plainly about the user's own money or days, so no
 * topic check may turn it away.
 */
export function ownDataQuestion(question: string, today: string): boolean {
	const q = foldText(question);
	if (adviceLike(question)) return false;
	const money =
		/\b(spen[dt]\w*|spending|bought|buy\w*|purchas\w*|money|categor\w*|shops?|impulse\w*|expens\w*|costs?|order\w*|paid|pay\w*|budget|bills?|score\w*|days?|week|month|habits?|treats?)\b|kolt\w*|vasarl\w*|vettem|penz\w*|kategori\w*|rendel\w*|fizet\w*|impulz\w*|szokas\w*/;
	const mine =
		/\b(i|my|me|mine|i'?ve|did i|was i)\b|\b(koltottem|vettem|vasarlasaim\w*|penzem|rendeltem|fizettem|napom|hetem|honapom)\b/;
	// A named period with "my", a money word or a review word ("How was my
	// November?", "How does November compare to October?").
	if (
		periodFromWords(question, today) &&
		(money.test(q) ||
			mine.test(q) ||
			/\b(how (was|did|is|does)|compar\w*|versus|vs|usual\w*|more|less|than|milyen|hogy alakult|szokas\w*|tobb|kevesebb)\b/.test(
				q,
			))
	)
		return true;
	return mine.test(q) && money.test(q);
}

// ---------------------------------------------------------------------------
// The answer in code, for when the model is down or keeps failing the guard.

const first = <T>(x: unknown): T | undefined =>
	Array.isArray(x) ? (x[0] as T) : undefined;

export function templateAnswer(report: Report, lang: Lang): string {
	const hu = lang === "hu";
	if (report.noData)
		return hu
			? `${String(report.range)}: ${String(report.noData)}.`
			: `For ${String(report.range)} I have nothing: ${String(report.noData)}.`;
	const range = String(report.range);
	const isDay = report.kind === "day";
	const lead = hu
		? `${range}: ${report.spent} ${report.count} vásárlásra (számlák nélkül).`
		: isDay
			? `${cap(range)} you spent ${report.spent} on ${report.count} purchase${report.count === 1 ? "" : "s"}.`
			: `From ${range} you spent ${report.spent} on ${report.count} purchases, bills left out.`;
	if (report.count === 0)
		return hu
			? `${range}: nincs vásárlásod.`
			: `${cap(isDay ? range : `from ${range}`)} you made no purchases.`;
	const parts = [lead];
	const focus = report.focus as Record<string, unknown> | undefined;
	if (focus) {
		parts.push(
			hu
				? `Ebből ${focus.what}: ${focus.spent} (${focus.purchases} vásárlás).`
				: `Of that, ${focus.what} was ${focus.spent} (${focus.purchases} purchase${focus.purchases === 1 ? "" : "s"}).`,
		);
	} else {
		const top = first<{ category: string; spent: string; share: string }>(
			report.categories,
		);
		if (top)
			parts.push(
				hu
					? `A legtöbb erre ment: ${top.category}, ${top.spent} (${top.share}).`
					: `Most went on ${top.category}: ${top.spent} (${top.share}).`,
			);
	}
	const imp = first<{
		shop: string | null;
		category: string | null;
		amount: string;
		day: string;
		why: string[];
	}>(report.impulse);
	const big = first<{
		shop: string | null;
		category: string | null;
		amount: string;
		day: string;
	}>(report.biggest);
	if (imp)
		parts.push(
			hu
				? `Leginkább hirtelen vásárlásnak tűnik: ${imp.shop ?? imp.category} ${imp.amount}, ${imp.day} (${imp.why[0]}).`
				: `The one that looks most like an impulse buy: ${imp.shop ?? imp.category} ${imp.amount} ${dayWords(imp.day)} (${imp.why[0]}).`,
		);
	else if (big)
		parts.push(
			hu
				? `A legnagyobb: ${big.shop ?? big.category} ${big.amount}, ${big.day}.`
				: `Biggest: ${big.shop ?? big.category} ${big.amount} ${dayWords(big.day)}.`,
		);
	const usual = report.usual as { vs: string } | undefined;
	if (usual && !focus)
		parts.push(hu ? `Összesen ${usual.vs}.` : `In all, ${usual.vs}.`);
	return parts.join(" ");
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dayWords = (day: string) =>
	day === "today" || day === "yesterday" ? day : `on ${day}`;

// ---------------------------------------------------------------------------
// Suggested questions (D8): only ones this user's data can answer.

export type Chip = { text: string; key: string };

const MONTH_NAMES = {
	en: [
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
	],
	hu: [
		"január",
		"február",
		"március",
		"április",
		"május",
		"június",
		"július",
		"augusztus",
		"szeptember",
		"október",
		"november",
		"december",
	],
};

/** What this user can ask next, from their own data; never the one just asked. */
export function chipsFor(
	data: ReportData,
	today: string,
	lang: Lang,
	asked?: string,
): string[] {
	const hu = lang === "hu";
	const rows = data.rows.filter((r) => !r.fixedCost);
	const thisMonthFrom = `${today.slice(0, 8)}01`;
	const lastTo = addDays(thisMonthFrom, -1);
	const lastFrom = `${lastTo.slice(0, 8)}01`;
	const inRange = (from: string, to: string) =>
		rows.filter((r) => dayOf(r) >= from && dayOf(r) <= to);
	const last = inRange(lastFrom, lastTo);
	const thisM = inRange(thisMonthFrom, today);
	const lastName = MONTH_NAMES[lang][
		Number(lastFrom.slice(5, 7)) - 1
	] as string;
	const out: Chip[] = [];
	const add = (key: string, text: string) => {
		if (text.length <= MOOSA_QUESTION_MAX) out.push({ key, text });
	};
	if (last.length >= 5)
		add(
			"review-last",
			hu
				? `Hogy alakult ${article(lastName)} ${lastName}?`
				: `How was my ${lastName}?`,
		);
	const week = inRange(addDays(today, -6), today);
	const byDay = groupBy(
		week.filter((r) => dayOf(r) < today),
		dayOf,
	);
	const [busiest] = byDay;
	if (
		busiest &&
		byDay.length >= 2 &&
		sum(busiest[1]) > 1.5 * median(byDay.map(([, r]) => sum(r)))
	) {
		const label = dayLabel(busiest[0], today);
		add(
			"why-day",
			hu
				? label === "yesterday"
					? "Miért költöttem tegnap ennyit?"
					: `Miért költöttem ennyit ${HU_WEEKDAY_ON[weekdayIndex(busiest[0])]}?`
				: `Why was ${label} so expensive?`,
		);
	}
	if (thisM.length >= 3)
		add(
			"most-this",
			hu
				? "Mire költöttem a legtöbbet ebben a hónapban?"
				: "What did I spend most on this month?",
		);
	const impulseLike = last.filter(
		(r) =>
			r.said === "impulse" ||
			r.said === "treat" ||
			r.said === "rough_day" ||
			r.pattern,
	);
	if (impulseLike.length >= 1 || last.length >= 10)
		add(
			"impulse-last",
			hu
				? `Melyik ${lastName}i vásárlásom volt hirtelen ötlet?`
				: `Which ${lastName} purchases were impulse buys?`,
		);
	const [bigDay] = groupBy(last, dayOf);
	if (bigDay && last.length >= 5) {
		const date = rangeWords(bigDay[0], bigDay[0]);
		add(
			"busiest-last",
			hu
				? `Miért költöttem ennyit ${date}-én?`
				: `Why did I spend so much on ${date}?`,
		);
	}
	const prevTo = addDays(lastFrom, -1);
	const prevFrom = `${prevTo.slice(0, 8)}01`;
	if (last.length >= 5 && inRange(prevFrom, prevTo).length >= 5) {
		const prevName = MONTH_NAMES[lang][
			Number(prevFrom.slice(5, 7)) - 1
		] as string;
		add(
			"compare-last",
			hu
				? `Mennyit költöttem ${inMonth(lastName)} és ${inMonth(prevName)}?`
				: `How does ${lastName} compare to ${prevName}?`,
		);
	}
	const label = rows.find((r) => r.label && r.label.length <= 40)?.label;
	if (label)
		add(
			"label",
			hu
				? `Mennyit költöttem erre: ${label}?`
				: `How much have I spent on ${label}?`,
		);
	// "usual" needs at least two earlier months with data.
	const months = earlierLike({
		kind: "month",
		from: thisMonthFrom,
		to: today,
		partial: true,
	}).filter((p) => data.firstDay !== null && p.from >= data.firstDay);
	const [shop] = groupBy(
		inRange(addDays(today, -29), today).filter(
			(r) => r.shop && r.shop !== "Bank transfer",
		),
		(r) => r.shop as string,
	);
	if (shop && months.length >= 2 && thisM.length >= 3)
		add(
			"usual-shop",
			hu
				? `Többet költök mostanában itt: ${shop[0]}, mint szokásosan?`
				: `Am I spending more at ${shop[0]} than usual?`,
		);
	const lastWeekFrom = addDays(today, -weekdayIndex(today) - 7);
	if (
		inRange(lastWeekFrom, addDays(lastWeekFrom, 6)).length >= 3 &&
		weekdayIndex(today) >= 2
	)
		add(
			"week-vs",
			hu
				? "Hogy alakult ez a hét a múlt héthez képest?"
				: "How is this week going compared to last week?",
		);
	if (out.length === 0 && rows.length > 0)
		add(
			"review-30",
			hu
				? "Mire ment el a pénzem az utolsó 30 napban?"
				: "Where did my money go in the last 30 days?",
		);
	const a = asked ? foldText(asked) : "";
	return out
		.filter((c) => foldText(c.text) !== a && !similar(c.key, a, lastName))
		.slice(0, 3)
		.map((c) => c.text);
}

/** Hungarian article: "az" before a vowel. */
const article = (word: string) =>
	/^[aáeéiíoóöőuúüű]/i.test(word) ? "az" : "a";

/** "novemberben", "januárban". */
const inMonth = (month: string) =>
	/[eéöőüű][^aáoóuú]*$/.test(month) ? `${month}ben` : `${month}ban`;

const HU_WEEKDAY_ON = [
	"hétfőn",
	"kedden",
	"szerdán",
	"csütörtökön",
	"pénteken",
	"szombaton",
	"vasárnap",
];

/** The chip asks what the question just asked. */
function similar(key: string, q: string, lastMonth: string): boolean {
	if (!q) return false;
	const m = foldText(lastMonth);
	if (key === "review-last")
		return q.includes(m) && /\b(how was|milyen)/.test(q);
	if (key === "impulse-last") return /impulz|impulse|hirtelen/.test(q);
	if (key === "most-this")
		return /\b(most|legtobb)/.test(q) && /this month|honap/.test(q);
	if (key === "week-vs")
		return /week|het/.test(q) && /compar|kepest|vs/.test(q);
	if (key === "why-day" || key === "busiest-last")
		return /\b(why|miert)\b/.test(q);
	if (key === "compare-last")
		return /compar|kepest|\bvs\b|versus/.test(q) || /\bes\b/.test(q);
	return false;
}

/** The period of a question, the default when it names none. */
export function askedPeriod(
	question: string,
	history: string[],
	today: string,
): { period: AskedPeriod; named: boolean } {
	const own = periodFromWords(question, today);
	if (own) return { period: own, named: true };
	if (!isFollowUp(question))
		return { period: defaultPeriod(today), named: false };
	for (const h of [...history].reverse()) {
		const p = periodFromWords(h, today);
		if (p) return { period: p, named: true };
	}
	return { period: defaultPeriod(today), named: false };
}
