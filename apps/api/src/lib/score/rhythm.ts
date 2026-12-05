import { formatMoney } from "../money";
import { baselineFor } from "./baseline";
import {
	DEAD_ZONE_HIGH,
	DEAD_ZONE_LOW,
	EXCEPTION_MULTIPLIER,
	NEUTRAL,
	RHYTHM_OVER_SLOPE,
	RHYTHM_UNDER_CAP,
	RHYTHM_UNDER_FULL_AT,
} from "./constants";
import type { DayData, Prepared } from "./days";
import type { ContributorResult } from "./types-internal";
import { ratioValue, WEEKDAY_NAMES, weekdayIndex } from "./util";

/** What the day was expected to cost, raised on a planned exception day. */
export function expectedSpend(usual: number, day: DayData): number {
	if (!day.exception) return usual;
	return day.exception.expectedExtra !== undefined
		? usual + day.exception.expectedExtra
		: usual * EXCEPTION_MULTIPLIER;
}

export const topPurchaseIds = (day: DayData, n = 3) =>
	[...day.purchases]
		.sort((a, b) => b.amount - a.amount || a.t.id.localeCompare(b.t.id))
		.slice(0, n)
		.map((x) => x.t.id);

/** Spending rhythm (25%): flexible spend against the user's usual for that weekday. */
export function spendingRhythm(p: Prepared, day: DayData): ContributorResult {
	const key = "spending_rhythm";
	if (day.purchases.length === 0)
		return {
			key,
			value: null,
			reason: "No flexible spending",
			transactionIds: [],
		};
	const base = baselineFor(p, day.date);
	if (!base)
		return {
			key,
			value: null,
			reason: "Still learning your usual spending",
			transactionIds: [],
		};
	const expected = expectedSpend(base.usual, day);
	const ratio = day.flexSpend / expected;
	const value = ratioValue(ratio, {
		neutral: NEUTRAL,
		low: DEAD_ZONE_LOW,
		high: DEAD_ZONE_HIGH,
		overSlope: RHYTHM_OVER_SLOPE,
		underCap: RHYTHM_UNDER_CAP,
		underFullAt: RHYTHM_UNDER_FULL_AT,
	});
	const spent = formatMoney(day.flexSpend, p.currency);
	const usualText =
		base.basis === "weekday"
			? `your usual ${WEEKDAY_NAMES[weekdayIndex(day.date)]}`
			: "your usual day";
	const planned = day.exception ? ` (planned: ${day.exception.label})` : "";
	let reason: string;
	if (ratio > DEAD_ZONE_HIGH)
		reason = `Spent ${spent}, ${ratio.toFixed(1)}× ${usualText}${planned}`;
	else if (ratio < DEAD_ZONE_LOW)
		reason = `Spent ${spent}, below ${usualText}${planned}`;
	else reason = `Spent ${spent}, close to ${usualText}${planned}`;
	return {
		key,
		value,
		reason,
		transactionIds: ratio > DEAD_ZONE_HIGH ? topPurchaseIds(day) : [],
	};
}
