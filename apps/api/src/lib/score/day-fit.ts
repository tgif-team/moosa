import { formatMoney } from "../money";
import {
	BASELINE_MAX_DAYS,
	DAY_FIT_MIN_SIMILAR_DAYS,
	DAY_FIT_UNDER_CAP,
	DEAD_ZONE_HIGH,
	DEAD_ZONE_LOW,
	NEUTRAL,
	RHYTHM_OVER_SLOPE,
	RHYTHM_UNDER_FULL_AT,
} from "./constants";
import { type DayData, type DayFeatures, dayOf, type Prepared } from "./days";
import { expectedSpend, topPurchaseIds } from "./rhythm";
import type { ContributorResult } from "./types-internal";
import { addDays, median, ratioValue } from "./util";

const FEATURE_KEYS = ["longDay", "deadline", "workout"] as const;
const FEATURE_WORDS: Record<(typeof FEATURE_KEYS)[number], string> = {
	longDay: "a long day",
	deadline: "a deadline coming",
	workout: "a workout",
};

const active = (f: DayFeatures | null) =>
	f ? FEATURE_KEYS.filter((k) => f[k]) : [];

export function describeDay(f: DayFeatures | null): string {
	const words = active(f).map((k) => FEATURE_WORDS[k]);
	if (words.length <= 1) return words[0] ?? "a regular day";
	return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/**
 * Day fit (15%): on a day with a long schedule, a deadline within 48h or a
 * workout, spending against what the user's own similar days cost.
 * Similar = same set of features if there are 3+ such days, else any shared
 * feature. Left out on regular days or without context.
 */
export function dayFit(p: Prepared, day: DayData): ContributorResult {
	const key = "day_fit";
	const mine = active(day.features);
	if (day.purchases.length === 0 || mine.length === 0)
		return {
			key,
			value: null,
			reason: day.features
				? "Counts only on long, deadline or workout days, so it sat this regular day out."
				: "Counts once Moosa can see your calendar or workouts, so it sat this day out.",
			transactionIds: [],
		};

	const exact: number[] = [];
	const overlap: number[] = [];
	const first = p.firstDataDate ?? day.date;
	for (let i = 1; i <= BASELINE_MAX_DAYS; i++) {
		const d = addDays(day.date, -i);
		if (d < first) break;
		const other = dayOf(p, d);
		if (other.exception || !other.features) continue;
		const theirs = active(other.features);
		if (theirs.length === mine.length && mine.every((k) => theirs.includes(k)))
			exact.push(other.flexSpend);
		if (mine.some((k) => theirs.includes(k))) overlap.push(other.flexSpend);
	}
	const samples = exact.length >= DAY_FIT_MIN_SIMILAR_DAYS ? exact : overlap;
	const typical = median(samples);
	if (samples.length < DAY_FIT_MIN_SIMILAR_DAYS || !typical || typical <= 0)
		return {
			key,
			value: null,
			reason: `Not enough days like this yet (${describeDay(day.features)})`,
			transactionIds: [],
		};

	const ratio = day.flexSpend / expectedSpend(typical, day);
	const value = ratioValue(ratio, {
		neutral: NEUTRAL,
		low: DEAD_ZONE_LOW,
		high: DEAD_ZONE_HIGH,
		overSlope: RHYTHM_OVER_SLOPE,
		underCap: DAY_FIT_UNDER_CAP,
		underFullAt: RHYTHM_UNDER_FULL_AT,
	});
	const what = describeDay(day.features);
	const typ = formatMoney(typical, p.currency);
	let reason: string;
	if (ratio > DEAD_ZONE_HIGH)
		reason = `With ${what}, spending ran ${ratio.toFixed(1)}× your similar days (${typ})`;
	else if (ratio < DEAD_ZONE_LOW)
		reason = `Held up well with ${what}: less than your similar days (${typ})`;
	else reason = `With ${what}, spending matched your similar days (${typ})`;
	return {
		key,
		value,
		reason,
		transactionIds: ratio > DEAD_ZONE_HIGH ? topPurchaseIds(day) : [],
	};
}
