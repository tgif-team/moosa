import {
	BASELINE_MAX_DAYS,
	USUAL_FLOOR_SHARE_OF_MEAN,
	WEEKDAY_MIN_SAMPLES,
} from "./constants";
import { dayOf, type Prepared } from "./days";
import { addDays, median, sum, weekdayIndex } from "./util";

export type Baseline = {
	/** Usual flexible spend for this weekday. */
	usual: number;
	/** "weekday" when the weekday had enough samples, else "all_days". */
	basis: "weekday" | "all_days";
	samples: number;
};

/**
 * The user's usual flexible spend for `date`'s weekday, from the days before
 * it: every day since the first day with data, up to 90 days back (so the
 * window grows from the first weeks to 90 days). Days without purchases count
 * as 0; planned exception days are left out. Median per weekday, falling back
 * to the median of all days when the weekday has fewer than 3 samples.
 */
export function baselineFor(p: Prepared, date: string): Baseline | null {
	if (!p.firstDataDate || p.firstDataDate >= date) return null;
	const weekday = weekdayIndex(date);
	const all: number[] = [];
	const same: number[] = [];
	for (let i = 1; i <= BASELINE_MAX_DAYS; i++) {
		const d = addDays(date, -i);
		if (d < p.firstDataDate) break;
		const day = dayOf(p, d);
		if (day.exception) continue;
		all.push(day.flexSpend);
		if (weekdayIndex(d) === weekday) same.push(day.flexSpend);
	}
	if (all.length === 0) return null;
	const byWeekday = same.length >= WEEKDAY_MIN_SAMPLES;
	const raw = median(byWeekday ? same : all) ?? 0;
	const floor = (USUAL_FLOOR_SHARE_OF_MEAN * sum(all)) / all.length;
	const usual = Math.max(raw, floor);
	if (usual <= 0) return null;
	return {
		usual,
		basis: byWeekday ? "weekday" : "all_days",
		samples: byWeekday ? same.length : all.length,
	};
}
