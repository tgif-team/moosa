import type { WeekSummary } from "@moosa/shared";
import { addDays } from "../score/util";
import { todayIn } from "./dates";
import { getReviewDays } from "./service";
import { WEEK_TREND_DAYS, weeklySummary, weekOf } from "./weekly";
import { composeWeekSentences } from "./weekly-sentences";

/**
 * GET /api/review/week: the week's numbers from the daily reviews (the three
 * weeks before it too, for the trend), worded on top.
 */
export async function getWeekSummary(
	userId: string,
	start: string,
	now: Date = new Date(),
): Promise<WeekSummary> {
	const today = todayIn(now);
	// No gaps, oldest first: weeklySummary reads the goals from the last day.
	const { days, ai } = await getReviewDays(
		userId,
		addDays(start, -WEEK_TREND_DAYS),
		weekOf(start, today).through,
	);
	const numbers = weeklySummary(days, start, today);
	return { ...numbers, sentences: await composeWeekSentences(numbers, { ai }) };
}
