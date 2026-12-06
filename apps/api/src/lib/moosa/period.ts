import { addDays, daysBetween, daysInMonth, weekdayIndex } from "../score/util";

/**
 * #224: the stretch of days a question is about, worked out in code (English
 * and Hungarian), so the numbers handed to the model are already right and
 * the model never counts dates. Null when the words name no period.
 */

export type PeriodKind = "day" | "week" | "month" | "year" | "range";

export type Period = {
	kind: PeriodKind;
	from: string;
	to: string;
	/** The period is still running (this week, this month, this year). */
	partial: boolean;
};

export type AskedPeriod = Period & { compare?: Period };

export type Lang = "en" | "hu";

/** Hungarian when the question has its letters or its everyday words. */
export function languageOf(text: string): Lang {
	const q = text.toLowerCase();
	if (/[őűáéíóöüú]/.test(q)) return "hu";
	return /\b(mennyi|mennyit|mire|mit|miert|hogy|volt|koltottem|honap|honapban|het|heten|tegnap|legtobb|vasarlas|vasarlasaim)\b/.test(
		q,
	)
		? "hu"
		: "en";
}

const fold = (s: string) =>
	s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Month stems: English full and short names, Hungarian names (any suffix). */
const MONTH_WORDS: [RegExp, number][] = [
	[/\b(january|jan|januar\w*)\b/, 1],
	[/\b(february|feb|februar\w*)\b/, 2],
	// Not "mar": folded, the Hungarian "már" (already) reads the same.
	[/\b(march|marcius\w*)\b/, 3],
	[/\b(april|apr|aprilis\w*)\b/, 4],
	// "may" is mostly a verb: only "in May", "May 2026" or "May 3" name it.
	[/\b(in may|may \d{1,4}|majus\w*)\b/, 5],
	[/\b(june|jun|junius\w*)\b/, 6],
	[/\b(july|jul|julius\w*)\b/, 7],
	[/\b(august|aug|augusztus\w*)\b/, 8],
	[/\b(september|sept|sep|szeptember\w*|szept)\b/, 9],
	[/\b(october|oct|oktober\w*|okt)\b/, 10],
	[/\b(november|nov|novemberi?\w*)\b/, 11],
	[/\b(december|dec|decemberi?\w*)\b/, 12],
];

const WEEKDAY_WORDS: [RegExp, number][] = [
	[/\b(monday|hetfo\w*)\b/, 0],
	[/\b(tuesday|tue|tues|kedd\w*)\b/, 1],
	[/\b(wednesday|szerda\w*|szerdan)\b/, 2],
	[/\b(thursday|thu|thurs|csutortok\w*)\b/, 3],
	[/\b(friday|fri|pentek\w*)\b/, 4],
	[/\b(saturday|szombat\w*)\b/, 5],
	[/\b(sunday|vasarnap\w*)\b/, 6],
];

const monthStart = (year: number, month: number) =>
	`${year}-${String(month).padStart(2, "0")}-01`;

const monthEndOf = (from: string) =>
	`${from.slice(0, 8)}${String(daysInMonth(from)).padStart(2, "0")}`;

const mondayOf = (date: string) => addDays(date, -weekdayIndex(date));

const capAtToday = (p: Period, today: string): Period =>
	p.to > today ? { ...p, to: today, partial: true } : p;

/** The named month, in this year or, when that is still ahead, last year. */
function namedMonth(month: number, today: string, year?: number): Period {
	let y = year ?? Number(today.slice(0, 4));
	let from = monthStart(y, month);
	if (year === undefined && from > today) {
		y -= 1;
		from = monthStart(y, month);
	}
	return capAtToday(
		{ kind: "month", from, to: monthEndOf(from), partial: false },
		today,
	);
}

/** Every month named in the words, in the order they appear. */
function monthsIn(q: string, today: string): Period[] {
	const found: { at: number; period: Period }[] = [];
	for (const [re, month] of MONTH_WORDS) {
		const global = new RegExp(re.source, "g");
		for (const m of q.matchAll(global)) {
			const after = q.slice((m.index ?? 0) + m[0].length);
			// "November 20" or "20 November" is a day, handled elsewhere.
			const before = q.slice(0, m.index ?? 0);
			if (
				/^\s*\d{1,2}(?!\d)(st|nd|rd|th|\.|-?(an|en|on|i|a|e))?\b/.test(after) &&
				!/^\s*\d{4}/.test(after)
			)
				continue;
			if (/\b\d{1,2}(st|nd|rd|th|\.)?\s*$/.test(before)) continue;
			const year = after.match(/^\s*(\d{4})\b/)?.[1];
			found.push({
				at: m.index ?? 0,
				period: namedMonth(month, today, year ? Number(year) : undefined),
			});
		}
	}
	return found
		.sort((a, b) => a.at - b.at)
		.map((f) => f.period)
		.filter((p, i, all) => all.findIndex((x) => x.from === p.from) === i);
}

/** "20 November", "November 20", "nov 20", "november 20-an", "2026-11-20". */
function dayIn(q: string, today: string): string | null {
	const iso = q.match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1];
	if (iso && iso <= today) return iso;
	for (const [re, month] of MONTH_WORDS) {
		const src = re.source.replace(/^\\b\(/, "(").replace(/\)\\b$/, ")");
		const a = q.match(
			new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+(?:of\\s+)?${src}`),
		);
		const b = q.match(new RegExp(`${src}\\s+(\\d{1,2})(?!\\d)`));
		const d = a?.[1] ?? (b ? b[b.length - 1] : undefined);
		if (!d) continue;
		const n = Number(d);
		const { from } = namedMonth(month, today);
		if (n < 1 || n > daysInMonth(from)) continue;
		const date = `${from.slice(0, 8)}${String(n).padStart(2, "0")}`;
		if (date <= today) return date;
	}
	return null;
}

const day = (date: string): Period => ({
	kind: "day",
	from: date,
	to: date,
	partial: false,
});

/**
 * The period a question names, and a second one when it compares two
 * ("October vs November", "this week compared to last week").
 */
export function periodFromWords(
	question: string,
	today: string,
): AskedPeriod | null {
	const q = fold(question);
	const thisMonth: Period = {
		kind: "month",
		from: `${today.slice(0, 8)}01`,
		to: today,
		partial: true,
	};
	const lastMonthTo = addDays(thisMonth.from, -1);
	const lastMonth: Period = {
		kind: "month",
		from: `${lastMonthTo.slice(0, 8)}01`,
		to: lastMonthTo,
		partial: false,
	};
	const monday = mondayOf(today);
	const thisWeek: Period = {
		kind: "week",
		from: monday,
		to: today,
		partial: true,
	};
	const lastWeek: Period = {
		kind: "week",
		from: addDays(monday, -7),
		to: addDays(monday, -1),
		partial: false,
	};

	const named: { at: number; period: Period }[] = [];
	const add = (re: RegExp, period: Period) => {
		const m = q.match(re);
		if (m) named.push({ at: m.index ?? 0, period });
	};

	add(/\b(last|previous|past) month\b|\b(mult|elozo) ?honap\w*/, lastMonth);
	add(
		/\bthis month\b|\b(ebben|ezen) a honap\w*|\be ?honap\w*|\bidei honap/,
		thisMonth,
	);
	add(
		/\b(last|previous|past) week\b|\b(mult|elozo) ?het(en|i|re|et)?\b/,
		lastWeek,
	);
	add(/\bthis week\b|\b(ezen|ezen a|e) ?het(en|i|re)?\b/, thisWeek);
	add(/\bthis year\b|\biden\b/, {
		kind: "year",
		from: `${today.slice(0, 4)}-01-01`,
		to: today,
		partial: true,
	});
	add(/\blast year\b|\btavaly\w*/, {
		kind: "year",
		from: `${Number(today.slice(0, 4)) - 1}-01-01`,
		to: `${Number(today.slice(0, 4)) - 1}-12-31`,
		partial: false,
	});
	add(/\byesterday\b|\btegnap\w*/, day(addDays(today, -1)));
	add(/\btoday\b|\bma\b|\bmai nap\w*/, day(today));
	add(
		/\bweekend\b|\bhetvege\w*/,
		(() => {
			// The weekend that has ended (or today's, on a Sunday).
			const idx = weekdayIndex(today);
			const sunday = idx === 6 ? today : addDays(monday, -1);
			return {
				kind: "range" as const,
				from: addDays(sunday, -1),
				to: sunday,
				partial: false,
			};
		})(),
	);

	// "last 10 days", "past 3 weeks", "last 2 months", "utolso 10 nap".
	const span = q.match(
		/\b(?:last|past|previous|utolso|elmult) (\d{1,3}|two|three|four|five|six|couple of|few) (day|days|week|weeks|month|months|nap|napban|het|hetben|honap|honapban)\b/,
	);
	if (span) {
		const words: Record<string, number> = {
			two: 2,
			three: 3,
			four: 4,
			five: 5,
			six: 6,
			"couple of": 2,
			few: 3,
		};
		const n = Math.max(1, words[span[1] as string] ?? Number(span[1]));
		const unit = span[2] as string;
		const days = /^(day|nap)/.test(unit)
			? n
			: /^(week|het)/.test(unit)
				? n * 7
				: null;
		let start = days !== null ? addDays(today, -(days - 1)) : thisMonth.from;
		if (days === null) {
			// "last 3 months": the 3 whole months before this one, and this one so far.
			let m = thisMonth.from;
			for (let i = 0; i < n; i++) m = `${addDays(m, -1).slice(0, 8)}01`;
			start = m;
		}
		named.push({
			at: span.index ?? 0,
			period: { kind: "range", from: start, to: today, partial: true },
		});
	}

	// "since September", "since 3 November", "szeptember ota".
	const since = q.match(/\bsince\b(.*)|(.*)\bota\b/);
	if (since) {
		const words = (since[1] ?? since[2] ?? "").trim();
		const d = dayIn(words, today) ?? monthsIn(words, today)[0]?.from;
		if (d) return { kind: "range", from: d, to: today, partial: true };
	}

	const date = dayIn(q, today);
	if (date) named.push({ at: q.search(/\d/), period: day(date) });

	for (const p of monthsIn(q, today))
		named.push({ at: monthPos(q, p), period: p });

	if (named.length === 0) {
		const wd = weekdayIn(q, today);
		if (wd) return wd;
		return null;
	}
	const sorted = named
		.sort((a, b) => a.at - b.at)
		.map((n) => n.period)
		.filter(
			(p, i, all) =>
				all.findIndex((x) => x.from === p.from && x.to === p.to) === i,
		);
	const [first, second] = sorted as [Period, Period | undefined];
	return second ? { ...first, compare: second } : first;
}

function monthPos(q: string, p: Period): number {
	const month = Number(p.from.slice(5, 7));
	const re = MONTH_WORDS.find(([, m]) => m === month)?.[0];
	return re ? q.search(re) : 0;
}

/** "on Tuesday", "last Friday", "kedden": the latest such day before today. */
function weekdayIn(q: string, today: string): Period | null {
	for (const [re, idx] of WEEKDAY_WORDS) {
		if (!re.test(q)) continue;
		let back = (weekdayIndex(today) - idx + 7) % 7;
		if (back === 0) back = 7;
		return day(addDays(today, -back));
	}
	return null;
}

/**
 * The question continues the last one ("and in October?", "what about Wolt?",
 * "why?"), so it may borrow that one's period and topic. Live, questions
 * asked back to back wrongly inherited them (#224).
 */
export function isFollowUp(question: string): boolean {
	const q = fold(question).trim();
	if (
		/^(and|but|what about|how about|also|then|so|es|meg|na es|es mi|mi a helyzet|hat)\b/.test(
			q,
		)
	)
		return true;
	return (q.match(/[a-z0-9]+/g) ?? []).length <= 3;
}

/** When nothing is named: the last 30 days. */
export function defaultPeriod(today: string): Period {
	return { kind: "range", from: addDays(today, -29), to: today, partial: true };
}

/**
 * The same stretch earlier on, for "usual" (#224 D7): the 3 months before a
 * month (same days of the month while it is running), the 4 weeks before a
 * week, the same weekday of the 4 weeks before a day, and the equal stretches
 * before any other range. A year has none.
 */
export function earlierLike(p: Period): Period[] {
	const len = daysBetween(p.from, p.to) + 1;
	if (p.kind === "year") return [];
	if (p.kind === "month") {
		const out: Period[] = [];
		let start = p.from;
		const lastDay = Number(p.to.slice(8));
		for (let i = 0; i < 3; i++) {
			start = `${addDays(start, -1).slice(0, 8)}01`;
			const end = p.partial
				? `${start.slice(0, 8)}${String(Math.min(lastDay, daysInMonth(start))).padStart(2, "0")}`
				: monthEndOf(start);
			out.push({ kind: "month", from: start, to: end, partial: false });
		}
		return out;
	}
	const step = p.kind === "day" ? 7 : p.kind === "week" ? 7 : len;
	const count = p.kind === "range" ? 3 : 4;
	return Array.from({ length: count }, (_, i) => ({
		kind: p.kind,
		from: addDays(p.from, -step * (i + 1)),
		to: addDays(p.to, -step * (i + 1)),
		partial: false,
	}));
}

/** Plain-words basis for "usual": "the 3 months before". */
export function usualBasis(p: Period, n: number, lang: Lang): string {
	const unit =
		p.kind === "month"
			? lang === "hu"
				? "hónap"
				: n === 1
					? "month"
					: "months"
			: p.kind === "week"
				? lang === "hu"
					? "hét"
					: n === 1
						? "week"
						: "weeks"
				: p.kind === "day"
					? lang === "hu"
						? "azonos nap"
						: n === 1
							? "same weekday"
							: "same weekdays"
					: lang === "hu"
						? "ugyanilyen hosszú szakasz"
						: n === 1
							? "stretch of the same length"
							: "stretches of the same length";
	return lang === "hu" ? `az előző ${n} ${unit}` : `the ${n} ${unit} before`;
}
