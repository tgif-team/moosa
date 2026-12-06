import { db, sql, transactions } from "@moosa/db";
import type { Goal, Money, MoosaOption } from "@moosa/shared";
import { getUserGoals } from "../pause/goals";
import { type Position, pickAlternatives } from "./alternatives";

/** The place a nudge names (#72): gathers what the picker needs. */

const DAY_MS = 86_400_000;
const LOOKBACK_DAYS = 42;
const RECENT_DAYS = 7;

export type OptionPurchase = {
	category: string | null;
	occurredAt: Date;
	amount: string;
	currency: string;
	merchantName: string | null;
	merchantRaw: string;
	locationType: "campus" | "home" | "gym" | "other" | null;
};

const median = (values: number[]) => {
	const s = [...values].sort((a, b) => a - b);
	const mid = Math.floor(s.length / 2);
	return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};

const names = (rows: OptionPurchase[]) =>
	rows.flatMap((r) =>
		r.merchantName ? [r.merchantName, r.merchantRaw] : [r.merchantRaw],
	);

/**
 * The list covers one campus. Imported and bank purchases carry no place, so
 * without a sign that the user is there we name nothing.
 */
const onCampus = (p: OptionPurchase) =>
	p.locationType === "campus" ||
	/corvinus/i.test(`${p.merchantName ?? ""} ${p.merchantRaw}`);

/** Pure. `purchases` may include anything; only those before `at` count. */
export function optionFrom(input: OptionInput): MoosaOption | null {
	return optionsFrom(input)[0] ?? null;
}

type OptionInput = {
	at: Date;
	category: string | null;
	goals: Goal[];
	purchases: OptionPurchase[];
	/** Where the phone is now (#147); used for this pick only, never stored. */
	position?: Position | null;
};

/** As `optionFrom`, with both places the picker offers, best first. Pure. */
export function optionsFrom(input: OptionInput): MoosaOption[] {
	const position = input.position ?? null;
	// Nothing fitting open near the phone: the campus pick, as with location off.
	if (position) {
		const near = pickOptions(input, position);
		if (near.length) return near;
	}
	return pickOptions(input, null);
}

function pickOptions(
	input: OptionInput,
	position: Position | null,
): MoosaOption[] {
	const { at, category } = input;
	if (!category) return [];
	const past = input.purchases.filter(
		(p) =>
			p.occurredAt < at &&
			at.getTime() - p.occurredAt.getTime() <= LOOKBACK_DAYS * DAY_MS &&
			Number(p.amount) > 0,
	);
	if (!position && !past.some(onCampus)) return [];
	const usual = past.filter((p) => p.category === category);
	const currency = usual.at(-1)?.currency;
	const costs = usual
		.filter((p) => p.currency === currency)
		.map((p) => Number(p.amount));
	if (!currency || !costs.length) return [];
	// Where the user usually is when they buy this.
	const places = usual.map((p) => p.locationType);
	const placeType =
		[...new Set(places)].sort(
			(a, b) =>
				places.filter((x) => x === b).length -
				places.filter((x) => x === a).length,
		)[0] ?? null;
	const recent = past.filter(
		(p) => at.getTime() - p.occurredAt.getTime() <= RECENT_DAYS * DAY_MS,
	);
	return pickAlternatives({
		at,
		position,
		usualCategory: category,
		usualCost: { amount: median(costs).toFixed(0), currency },
		placeType,
		goals: input.goals,
		recentMerchants: names(recent),
		knownMerchants: names(past),
	});
}

/** The user's purchases in the LOOKBACK_DAYS before `at`, oldest first. */
function loadPurchases(userId: string, at: Date): Promise<OptionPurchase[]> {
	const from = new Date(at.getTime() - LOOKBACK_DAYS * DAY_MS);
	return db
		.select({
			category: transactions.category,
			occurredAt: transactions.occurredAt,
			amount: transactions.amount,
			currency: transactions.currency,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			locationType: transactions.locationType,
		})
		.from(transactions)
		.where(
			sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${from.toISOString()} and ${transactions.occurredAt} < ${at.toISOString()}`,
		)
		.orderBy(transactions.occurredAt);
}

export async function loadOption(
	userId: string,
	at: Date,
	category: string | null,
	position?: Position | null,
): Promise<MoosaOption | null> {
	if (!category) return null;
	const [goals, purchases] = await Promise.all([
		getUserGoals(userId),
		loadPurchases(userId, at),
	]);
	return optionFrom({ at, category, goals, purchases, position });
}

/** Up to two places for the options screen. */
export async function loadOptions(
	userId: string,
	at: Date,
	category: string,
	position?: Position | null,
): Promise<MoosaOption[]> {
	const [goals, purchases] = await Promise.all([
		getUserGoals(userId),
		loadPurchases(userId, at),
	]);
	return optionsFrom({ at, category, goals, purchases, position });
}

/**
 * After the user left a clothes order in a Pause (#147): a cheaper clothes
 * shop near campus for when they still need something. Pure. The basket total
 * stands in for the usual cost; shops bought from in the last week are skipped.
 */
export function pauseOptionFrom(input: {
	at: Date;
	total: Money;
	goals: Goal[];
	purchases: OptionPurchase[];
}): MoosaOption | null {
	const { at } = input;
	const recent = input.purchases.filter(
		(p) =>
			p.occurredAt < at &&
			at.getTime() - p.occurredAt.getTime() <= RECENT_DAYS * DAY_MS,
	);
	const [first] = pickAlternatives({
		at,
		usualCategory: "shopping",
		usualCost: input.total,
		placeType: null,
		goals: input.goals,
		recentMerchants: names(recent),
		knownMerchants: names(input.purchases.filter((p) => p.occurredAt < at)),
		kinds: ["clothes"],
		later: true,
	});
	return first ?? null;
}

export async function loadPauseOption(
	userId: string,
	at: Date,
	total: Money,
): Promise<MoosaOption | null> {
	const [goals, purchases] = await Promise.all([
		getUserGoals(userId),
		loadPurchases(userId, at),
	]);
	return pauseOptionFrom({ at, total, goals, purchases });
}
