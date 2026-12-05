// Habit summary: plain numbers and a few friendly sentences, computed
// deterministically (no LLM), so the confirmation screen never makes things up.
import type { HabitSummary, LearningStage } from "@moosa/shared";
import { stageOf } from "../score/stage";
import { localDay, localTime } from "./values";

export type SummaryTransaction = {
	amount: string;
	/** Used to tell regular bills apart (one rent, one phone plan...). */
	merchantRaw: string;
	currency: string;
	category: string | null;
	occurredAt: Date;
	dateOnly: boolean;
	fixedCost: boolean;
};

type Period = { from: string; to: string };
type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY_NAMES: Record<Weekday, string> = {
	mon: "Mondays",
	tue: "Tuesdays",
	wed: "Wednesdays",
	thu: "Thursdays",
	fri: "Fridays",
	sat: "Saturdays",
	sun: "Sundays",
};
const LABELS: Record<string, string> = {
	fast_food: "Fast food",
	delivery: "Food delivery",
	restaurant: "Eating out",
	groceries: "Groceries",
	coffee: "Coffee",
	bars: "Bars",
	transport: "Transport",
	shopping: "Shopping",
	entertainment: "Entertainment",
	fitness: "Fitness",
	canteen: "Canteen",
	subscription: "Subscriptions",
	rent: "Rent",
	utilities: "Utilities",
	phone: "Phone",
	insurance: "Insurance",
	other: "Other",
};

/**
 * docs/SCORE.md "Learning period", exactly as the score engine decides it
 * (lib/score/stage.ts): learning through data day 7 and until 10 flexible
 * purchases, early from day 8, full from day 28.
 */
export function learningStage(
	daysWithData: number,
	purchases: number,
): LearningStage {
	return stageOf(daysWithData, purchases);
}

export const categoryLabel = (category: string) =>
	LABELS[category] ??
	category.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const DAY_MS = 86_400_000;
const dayNumber = (day: string) =>
	Math.floor(Date.parse(`${day}T12:00:00Z`) / DAY_MS);
const fromDayNumber = (n: number) =>
	new Date(n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day: string) =>
	WEEKDAYS[(new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7] as Weekday;
const units = (cents: number) => Math.round(cents / 100);
const toCents = (amount: string) => Math.round(Math.abs(Number(amount)) * 100);

function bucket(hour: number) {
	if (hour >= 5 && hour < 12) return "morning";
	if (hour >= 12 && hour < 17) return "afternoon";
	if (hour >= 17 && hour < 22) return "evening";
	return "night";
}

/**
 * @param transactions the user's spending (or a file's purchases before saving)
 * @param coveredPeriods periods an import vouches for: every day in them counts
 *   as a day with data, even a day without purchases (docs/SCORE.md "Head start").
 */
export function buildSummary(
	transactions: SummaryTransaction[],
	coveredPeriods: Period[] = [],
): HabitSummary {
	const days = new Set<number>();
	for (const t of transactions) days.add(dayNumber(localDay(t.occurredAt)));
	for (const p of coveredPeriods)
		for (let d = dayNumber(p.from); d <= dayNumber(p.to); d++) days.add(d);
	const daysWithData = days.size;
	const purchases = transactions.length;
	// The engine counts flexible purchases only: fixed costs are not choices.
	const flexibleCount = transactions.filter((t) => !t.fixedCost).length;
	const learning = {
		daysWithData,
		purchases: flexibleCount,
		stage: learningStage(daysWithData, flexibleCount),
	};
	const sortedDays = [...days].sort((a, b) => a - b);
	const first = sortedDays[0];
	const last = sortedDays[sortedDays.length - 1];
	const period =
		first === undefined || last === undefined
			? null
			: { from: fromDayNumber(first), to: fromDayNumber(last) };
	const daysCovered = period ? (last as number) - (first as number) + 1 : 0;

	const counts = new Map<string, number>();
	for (const t of transactions)
		counts.set(t.currency, (counts.get(t.currency) ?? 0) + 1);
	const currency =
		[...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
	const inCurrency = transactions.filter((t) => t.currency === currency);
	const flexible = inCurrency.filter((t) => !t.fixedCost);
	const fixed = inCurrency.filter((t) => t.fixedCost);
	// Bills are monthly: one typical charge per bill, however long the period.
	const bills = new Map<string, number[]>();
	for (const t of fixed) {
		const key = t.merchantRaw.toLowerCase();
		bills.set(key, [...(bills.get(key) ?? []), toCents(t.amount)]);
	}
	const fixedMonthly = [...bills.values()].reduce((s, list) => {
		const sorted = [...list].sort((a, b) => a - b);
		return s + (sorted[Math.floor(sorted.length / 2)] ?? 0);
	}, 0);
	const perMonth = (cents: number) =>
		daysCovered ? units((cents / daysCovered) * 30) : 0;
	const sum = (list: SummaryTransaction[]) =>
		list.reduce((s, t) => s + toCents(t.amount), 0);
	const flexTotal = sum(flexible);

	// Average flexible spend per weekday, over every such weekday in the period.
	const weekdayTotals = Object.fromEntries(
		WEEKDAYS.map((w) => [w, 0]),
	) as Record<Weekday, number>;
	const weekdayCount = { ...weekdayTotals };
	if (period)
		for (let d = dayNumber(period.from); d <= dayNumber(period.to); d++)
			weekdayCount[weekdayOf(fromDayNumber(d))]++;
	for (const t of flexible)
		weekdayTotals[weekdayOf(localDay(t.occurredAt))] += toCents(t.amount);
	const usualPerWeekday = Object.fromEntries(
		WEEKDAYS.map((w) => [
			w,
			weekdayCount[w] ? units(weekdayTotals[w] / weekdayCount[w]) : 0,
		]),
	) as Record<Weekday, number>;

	const byCategory = new Map<string, { cents: number; n: number }>();
	for (const t of flexible) {
		const key = t.category ?? "other";
		const entry = byCategory.get(key) ?? { cents: 0, n: 0 };
		entry.cents += toCents(t.amount);
		entry.n++;
		byCategory.set(key, entry);
	}
	const topCategories = [...byCategory.entries()]
		.sort((a, b) => b[1].cents - a[1].cents)
		.slice(0, 5)
		.map(([category, { cents, n }]) => ({
			category,
			label: categoryLabel(category),
			amount: units(cents),
			share: flexTotal ? Math.round((cents / flexTotal) * 100) / 100 : 0,
			purchases: n,
		}));

	const timed = flexible.filter((t) => !t.dateOnly);
	const timedTotal = sum(timed);
	let timeOfDay: HabitSummary["timeOfDay"] = null;
	let afterSix = 0;
	if (timedTotal > 0) {
		const shares = { morning: 0, afternoon: 0, evening: 0, night: 0 };
		for (const t of timed) {
			const hour = Number(localTime(t.occurredAt).slice(0, 2));
			shares[bucket(hour)] += toCents(t.amount);
			if (hour >= 18 || hour < 5) afterSix += toCents(t.amount);
		}
		const round = (v: number) => Math.round((v / timedTotal) * 100) / 100;
		timeOfDay = {
			morning: round(shares.morning),
			afternoon: round(shares.afternoon),
			evening: round(shares.evening),
			night: round(shares.night),
		};
		afterSix /= timedTotal;
	}

	const patterns = buildPatterns({
		timeOfDay,
		afterSix,
		usualPerWeekday,
		topCategories,
		flexibleCount: flexible.length,
		fixedBills: bills.size,
		fixedCount: fixed.length,
		daysCovered,
	});

	return {
		period,
		daysCovered,
		purchases,
		currency,
		otherCurrencyPurchases: purchases - inCurrency.length,
		fixedCosts: { purchases: fixed.length, monthly: units(fixedMonthly) },
		usualMonthlyFlexible: perMonth(flexTotal),
		usualPerWeekday,
		topCategories,
		timeOfDay,
		patterns,
		learning,
	};
}

type PatternInput = {
	timeOfDay: HabitSummary["timeOfDay"];
	afterSix: number;
	usualPerWeekday: Record<Weekday, number>;
	topCategories: HabitSummary["topCategories"];
	flexibleCount: number;
	fixedBills: number;
	fixedCount: number;
	daysCovered: number;
};

/** 3-5 friendly, non-judgmental sentences, each backed by a number above. */
export function buildPatterns(p: PatternInput): string[] {
	const out: string[] = [];
	if (!p.flexibleCount || !p.daysCovered) return out;

	if (p.timeOfDay) {
		if (p.afterSix >= 0.5)
			out.push("Most of your spending happens after 6 pm.");
		else if (p.timeOfDay.morning >= 0.4)
			out.push("A good part of your spending happens in the morning.");
		else if (p.timeOfDay.afternoon >= 0.5)
			out.push("Most of your spending happens in the afternoon.");
	}

	const days = Object.entries(p.usualPerWeekday) as [Weekday, number][];
	const average = days.reduce((s, [, v]) => s + v, 0) / 7;
	const [bigDay, bigValue] = [...days].sort((a, b) => b[1] - a[1])[0] as [
		Weekday,
		number,
	];
	if (p.daysCovered >= 14 && average > 0 && bigValue >= average * 1.25)
		out.push(`${DAY_NAMES[bigDay]} are usually your biggest day.`);
	const weekend = (p.usualPerWeekday.sat + p.usualPerWeekday.sun) / 2;
	const weekday =
		days
			.filter(([d]) => d !== "sat" && d !== "sun")
			.reduce((s, [, v]) => s + v, 0) / 5;
	if (
		p.daysCovered >= 14 &&
		weekday > 0 &&
		bigDay !== "sat" &&
		bigDay !== "sun"
	) {
		if (weekend >= weekday * 1.3)
			out.push("You tend to spend more at weekends.");
		else if (weekend <= weekday * 0.7)
			out.push("Your weekends are usually calmer than your weekdays.");
	}

	const named = p.topCategories.filter((c) => c.category !== "other");
	const top = named[0];
	if (top && top.share >= 0.15)
		out.push(
			`Your biggest everyday category is ${top.label.toLowerCase()}, about ${Math.round(top.share * 100)}% of the total.`,
		);

	const weeks = p.daysCovered / 7;
	const frequent = [...named].sort((a, b) => b.purchases - a.purchases)[0];
	if (frequent && weeks >= 1 && frequent.purchases / weeks >= 3)
		out.push(
			`${frequent.label} shows up about ${Math.round(frequent.purchases / weeks)} times a week.`,
		);

	if (p.fixedCount)
		out.push(
			p.fixedBills === 1
				? "We spotted a regular bill and left it out of your score."
				: `We spotted ${p.fixedBills} regular bills, like rent or subscriptions, and left them out of your score.`,
		);

	if (out.length < 3 && weeks >= 1)
		out.push(
			`You make about ${Math.max(1, Math.round(p.flexibleCount / weeks))} purchases a week.`,
		);
	return out.slice(0, 5);
}
