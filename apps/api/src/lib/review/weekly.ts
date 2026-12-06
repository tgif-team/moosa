import {
	type DailyReview,
	WEEK_LEVEL_BAND,
	WEEK_TREND_DAYS,
	WEEK_TREND_MIN_DAYS,
	type WeekGoal,
	type WeekSummary,
} from "@moosa/shared";
import { SCORE_TIME_ZONE } from "../score/constants";
import {
	addDays,
	daysBetween,
	localParts,
	toMoney,
	weekdayIndex,
} from "../score/util";

// Pure: turns daily reviews into the week's numbers. No database imports, so
// it tests without one (dates.ts reaches the database through ./load, so the
// Budapest "today" is derived here from the same time zone instead).

// The trend constants live in @moosa/shared so the phone compares the same
// way; re-exported here so the server keeps importing them from this file.
export { WEEK_LEVEL_BAND, WEEK_TREND_DAYS, WEEK_TREND_MIN_DAYS };

export type WeekDay = { review: DailyReview; purchases: number };

export type WeekNumbers = Omit<WeekSummary, "sentences">;

/** The week starting `start` (a Monday), as far as `today` has come. */
export function weekOf(start: string, today: string) {
	const end = addDays(start, 6);
	return {
		start,
		end,
		through: today < end ? today : end,
		// From the Monday after, the week reads as finished ("Held", "Your week
		// averaged"): Monday is the only day the check-in still shows it (from
		// Tuesday it moves on), so waiting a day longer meant never. A purchase
		// that lands late on Monday can still move the figures.
		complete: today > end,
	};
}

export function weekStartError(start: string, now: Date): string | null {
	if (weekdayIndex(start) !== 0) return "start is not a Monday";
	const today = localParts(now.toISOString(), SCORE_TIME_ZONE).date;
	if (start > today) return "start is in the future";
	return null;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function trendOf(
	days: WeekDay[],
	start: string,
	average: number | null,
): WeekNumbers["trend"] {
	if (average === null) return null;
	const from = addDays(start, -WEEK_TREND_DAYS);
	const scores = days
		.filter((d) => d.review.date >= from && d.review.date < start)
		.map((d) => d.review.score)
		.filter((s): s is number => s !== null);
	if (scores.length < WEEK_TREND_MIN_DAYS) return null;
	const previousAverage = Math.round(mean(scores));
	const delta = average - previousAverage;
	return {
		previousAverage,
		delta,
		direction:
			Math.abs(delta) < WEEK_LEVEL_BAND ? "level" : delta > 0 ? "up" : "down",
	};
}

export function weeklySummary(
	days: WeekDay[],
	start: string,
	today: string,
): WeekNumbers {
	const win = weekOf(start, today);
	const inWeek = days.filter(
		(d) => d.review.date >= start && d.review.date <= win.through,
	);
	const scored = inWeek.flatMap((d) =>
		d.review.score === null || d.review.tier === null
			? []
			: [{ date: d.review.date, score: d.review.score, tier: d.review.tier }],
	);
	const average = scored.length
		? Math.round(mean(scored.map((s) => s.score)))
		: null;
	let bestDay: WeekNumbers["bestDay"] = null;
	for (const s of scored) if (!bestDay || s.score > bestDay.score) bestDay = s;

	const hasPurchases = inWeek.reduce((n, d) => n + d.purchases, 0) > 0;
	const last = inWeek[inWeek.length - 1]?.review;
	const goals: WeekGoal[] = [];
	for (const c of last?.goalCheckIns ?? []) {
		const base = { goalId: c.goalId, label: c.label };
		if (c.type === "limit") {
			const outcome = (slipped: boolean) =>
				!hasPurchases ? "no_data" : slipped ? "slipped" : "held";
			if (c.period === "week") {
				const over = Number(c.spentSoFar.amount) - Number(c.cap.amount);
				goals.push({
					...base,
					kind: "limit_week",
					outcome: outcome(over > 0),
					subject: c.subject,
					cap: c.cap,
					spent: c.spentSoFar,
					over: toMoney(over, c.cap.currency),
				});
			} else if (c.period === "month") {
				goals.push({
					...base,
					kind: "limit_month",
					outcome: outcome(c.status === "over_cap" || c.status === "over_pace"),
					subject: c.subject,
					cap: c.cap,
					spent: c.spentSoFar,
					evenPace: c.evenPaceToDate,
				});
			} else {
				let daysHeld = 0;
				for (const d of inWeek) {
					const own = d.review.goalCheckIns.find(
						(x) => x.type === "limit" && x.goalId === c.goalId,
					);
					if (
						own?.type === "limit" &&
						Number(own.spentSoFar.amount) <= Number(own.cap.amount)
					)
						daysHeld++;
				}
				const daysCounted = daysBetween(start, win.through) + 1;
				goals.push({
					...base,
					kind: "limit_day",
					outcome: outcome(daysHeld < daysCounted),
					subject: c.subject,
					cap: c.cap,
					daysHeld,
					daysCounted,
				});
			}
		} else if (c.type === "swap") {
			goals.push({
				...base,
				kind: "swap",
				outcome:
					c.status === "on_track"
						? "held"
						: c.status === "slipping"
							? "slipped"
							: "no_data",
				avoid: c.avoid,
				prefer: c.prefer,
				avoidCount: c.avoidCount,
				preferCount: c.preferCount,
			});
		} else {
			goals.push({
				...base,
				kind: "save_toward",
				outcome: "no_data",
				target: c.target,
				by: c.by,
				...(c.every ? { every: c.every } : {}),
			});
		}
	}

	return {
		...win,
		average,
		scoredDays: scored.length,
		trend: trendOf(days, start, average),
		bestDay,
		goals,
	};
}
