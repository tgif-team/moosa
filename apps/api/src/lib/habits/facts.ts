// Habits the AI noticed (#46), step 1: the facts, found by code. The AI only
// picks and rewords these (./phrase.ts); every number it may use is here.
// Bank and statement rows have no time of day, so no fact is about one.
import type { Goal, NoticedHabitKind } from "@moosa/shared";
import {
	buildSummary,
	categoryLabel,
	type SummaryTransaction,
} from "../import/summary";
import { localDay } from "../import/values";
import { formatMoney } from "../money";
import { type ClaimFilter, periodWords, shopName } from "./claims";

export type HabitRow = SummaryTransaction & { merchantName: string | null };
type Period = { from: string; to: string };

export type HabitFact = {
	/** Stable id of the fact, e.g. "weekday:sun:delivery". */
	key: string;
	kind: NoticedHabitKind;
	/** The rule-phrased habit, used when there is no AI answer. */
	text: string;
	evidence: string;
	/** The category it is about, to put facts about the user's goals first. */
	category: string | null;
	/** What its wording must name (and no other weekday). */
	subject: ClaimFilter;
	/** How telling it is; higher first. */
	strength: number;
};

const NO_SUBJECT: ClaimFilter = {
	merchant: null,
	category: null,
	weekday: null,
};

/** Below this there is too little to say anything true. */
export const HABIT_MINIMUM = { days: 14, purchases: 10 };

type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY: Record<Weekday, [one: string, many: string]> = {
	mon: ["Monday", "Mondays"],
	tue: ["Tuesday", "Tuesdays"],
	wed: ["Wednesday", "Wednesdays"],
	thu: ["Thursday", "Thursdays"],
	fri: ["Friday", "Fridays"],
	sat: ["Saturday", "Saturdays"],
	sun: ["Sunday", "Sundays"],
};

const DAY_MS = 86_400_000;
const dayNumber = (day: string) =>
	Math.floor(Date.parse(`${day}T12:00:00Z`) / DAY_MS);
const weekdayOf = (day: string) =>
	WEEKDAYS[(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7] as Weekday;
const cents = (amount: string) => Math.round(Math.abs(Number(amount)) * 100);
const money = formatMoney;
const lower = (label: string) => label.toLowerCase();

/** At least 14 days and 10 purchases: enough to say anything true. */
export function enoughHistory(rows: HabitRow[], periods: Period[] = []) {
	const { currency, period, daysCovered } = buildSummary(rows, periods);
	return Boolean(
		currency &&
			period &&
			daysCovered >= HABIT_MINIMUM.days &&
			rows.length >= HABIT_MINIMUM.purchases,
	);
}

/** The facts worth saying, most telling first; empty with too little history. */
export function findFacts(
	rows: HabitRow[],
	periods: Period[] = [],
	goals: Goal[] = [],
): HabitFact[] {
	const summary = buildSummary(rows, periods);
	const { currency, period, daysCovered } = summary;
	if (
		!currency ||
		!period ||
		daysCovered < HABIT_MINIMUM.days ||
		rows.length < HABIT_MINIMUM.purchases
	)
		return [];
	const weeks = daysCovered / 7;
	const flexible = rows.filter((t) => t.currency === currency && !t.fixedCost);
	const facts: HabitFact[] = [];

	// Biggest day of the week, by average spend.
	const perDay = summary.usualPerWeekday;
	const average = WEEKDAYS.reduce((s, w) => s + perDay[w], 0) / 7;
	const [bigDay, bigValue] = WEEKDAYS.map((w) => [w, perDay[w]] as const).sort(
		(a, b) => b[1] - a[1],
	)[0] as [Weekday, number];
	if (average > 0 && bigValue >= average * 1.25)
		facts.push({
			key: `weekday:${bigDay}`,
			kind: "weekday",
			text: `${DAY[bigDay][1]} are usually your biggest spending day.`,
			evidence: `About ${money(bigValue, currency)} on an average ${DAY[bigDay][0]}`,
			category: null,
			subject: { merchant: null, category: null, weekday: bigDay },
			strength: bigValue / average,
		});

	// One weekday that holds a category, e.g. delivery on Sundays.
	const byCategory = new Map<string, HabitRow[]>();
	for (const t of flexible) {
		if (!t.category || t.category === "other" || t.category === "dont_remember")
			continue;
		byCategory.set(t.category, [...(byCategory.get(t.category) ?? []), t]);
	}
	for (const [category, list] of byCategory) {
		if (list.length < 4) continue;
		const counts = new Map<Weekday, number>();
		for (const t of list) {
			const w = weekdayOf(localDay(t.occurredAt));
			counts.set(w, (counts.get(w) ?? 0) + 1);
		}
		const [day, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] as [
			Weekday,
			number,
		];
		const share = n / list.length;
		if (n < 3 || share < 0.4) continue;
		const label = lower(categoryLabel(category));
		facts.push({
			key: `weekday:${day}:${category}`,
			kind: "weekday",
			text: `${DAY[day][1]} are your biggest ${label} day.`,
			evidence: `${n} of your ${list.length} ${label} purchases were on a ${DAY[day][0]}`,
			category,
			subject: { merchant: null, category, weekday: day },
			strength: share * 2,
		});
	}

	// Where the everyday money goes, and what comes back every week.
	const named = summary.topCategories.filter(
		(c) => c.category !== "other" && c.category !== "dont_remember",
	);
	const top = named[0];
	if (top && top.share >= 0.25)
		facts.push({
			key: `share:${top.category}`,
			kind: "category",
			text: `Your biggest everyday spending is on ${lower(top.label)}.`,
			evidence: `${Math.round(top.share * 100)}% of your everyday spending`,
			category: top.category,
			subject: { merchant: null, category: top.category, weekday: null },
			strength: top.share * 3,
		});
	for (const c of named) {
		const perWeek = c.purchases / weeks;
		if (perWeek < 3) continue;
		facts.push({
			key: `frequency:${c.category}`,
			kind: "category",
			text: `${c.label} is a regular part of your week.`,
			evidence: `About ${Math.round(perWeek)} purchases a week`,
			category: c.category,
			subject: { merchant: null, category: c.category, weekday: null },
			strength: perWeek / 3,
		});
	}

	// Places the user keeps going back to. Only shops with a known category
	// (a repeated payment to a person is not a habit to point out), and never
	// a name with a card or account number in it.
	const byMerchant = new Map<string, HabitRow[]>();
	for (const t of flexible) {
		const name = shopName(t);
		if (!name) continue;
		byMerchant.set(name, [...(byMerchant.get(name) ?? []), t]);
	}
	for (const [name, list] of byMerchant) {
		if (list.length < 4 || list.length / weeks < 1) continue;
		facts.push({
			key: `merchant:${name.toLowerCase()}`,
			kind: "merchant",
			text: `You're a regular at ${name}.`,
			evidence: `${list.length} purchases in ${periodWords(daysCovered)}`,
			category: list[0]?.category ?? null,
			subject: { merchant: name, category: null, weekday: null },
			strength: list.length / weeks,
		});
	}

	// Bills that come back every month.
	const bills = new Set(
		rows
			.filter((t) => t.currency === currency && t.fixedCost)
			.map((t) => t.merchantRaw.toLowerCase()),
	).size;
	if (bills && summary.fixedCosts.monthly > 0)
		facts.push({
			key: "recurring:bills",
			kind: "recurring",
			text:
				bills === 1
					? "You have a regular bill that comes back every month."
					: `You have ${bills} regular bills that come back every month.`,
			evidence: `About ${money(summary.fixedCosts.monthly, currency)} a month in bills`,
			category: null,
			subject: NO_SUBJECT,
			strength: 1,
		});

	// Which part of the month is busiest (after payday, for most people).
	if (daysCovered >= 28) {
		const parts = [
			{ name: "first", days: 0, spent: 0 },
			{ name: "middle", days: 0, spent: 0 },
			{ name: "last", days: 0, spent: 0 },
		];
		const partOf = (day: string) => {
			const date = Number(day.slice(8, 10));
			return parts[date <= 10 ? 0 : date <= 20 ? 1 : 2] as (typeof parts)[0];
		};
		for (let d = dayNumber(period.from); d <= dayNumber(period.to); d++)
			partOf(new Date(d * DAY_MS).toISOString().slice(0, 10)).days++;
		for (const t of flexible)
			partOf(localDay(t.occurredAt)).spent += cents(t.amount) / 100;
		const daily = parts.map((p) => ({
			...p,
			perDay: p.days ? p.spent / p.days : 0,
		}));
		const [busy, ...rest] = [...daily].sort((a, b) => b.perDay - a.perDay);
		const others =
			rest.reduce((s, p) => s + p.spent, 0) /
			Math.max(
				1,
				rest.reduce((s, p) => s + p.days, 0),
			);
		if (busy && others > 0 && busy.perDay >= others * 1.4)
			facts.push({
				key: `month:${busy.name}`,
				kind: busy.name === "first" ? "payday" : "other",
				text: `You spend the most in the ${busy.name} ten days of the month.`,
				evidence: `About ${money(busy.perDay, currency)} a day then, ${money(others, currency)} on other days`,
				category: null,
				subject: NO_SUBJECT,
				strength: busy.perDay / others - 0.4,
			});
	}

	// Weekends against weekdays.
	const weekend = (perDay.sat + perDay.sun) / 2;
	const weekday =
		(perDay.mon + perDay.tue + perDay.wed + perDay.thu + perDay.fri) / 5;
	const bigOnWeekend = facts.some(
		(f) => f.key === "weekday:sat" || f.key === "weekday:sun",
	);
	if (weekday > 0 && weekend > 0) {
		const ratio = weekend / weekday;
		const evidence = `About ${money(weekend, currency)} a weekend day, ${money(weekday, currency)} a weekday`;
		if (ratio >= 1.3)
			facts.push({
				key: "weekend:more",
				kind: "weekend",
				text: "You spend more at weekends than on weekdays.",
				evidence,
				category: null,
				subject: NO_SUBJECT,
				strength: bigOnWeekend ? ratio / 2 : ratio,
			});
		else if (ratio <= 0.7)
			facts.push({
				key: "weekend:calmer",
				kind: "weekend",
				text: "Your weekends are calmer than your weekdays.",
				evidence,
				category: null,
				subject: NO_SUBJECT,
				strength: 1 / ratio,
			});
	}

	// Facts about what the user wants to change come first.
	const goalWords = new Set(
		goals.flatMap((g) =>
			g.type === "limit"
				? [g.subject]
				: g.type === "swap"
					? [g.avoid, g.prefer]
					: [],
		),
	);
	const aboutGoal = (f: HabitFact) =>
		f.category !== null && goalWords.has(f.category) ? 1 : 0;
	return facts
		.filter((f) => f.text.length <= 120 && f.evidence.length <= 80)
		.sort((a, b) => aboutGoal(b) - aboutGoal(a) || b.strength - a.strength);
}
