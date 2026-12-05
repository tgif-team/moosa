import { db, desc, eq, reviewCache } from "@moosa/db";
import type { DailyReview, Goal, Money } from "@moosa/shared";
import { todayIn } from "../review/dates";
import { getReviewRange } from "../review/service";
import { addDays } from "../score/util";
import { withTimeout } from "./question";
import type { GoalMatch } from "./rules";

export type Room = {
	subject: string;
	period: "day" | "week" | "month";
	remaining: Money;
	/** How far spending is past the limit; 0 when not past it. */
	over: Money;
	wouldExceed: boolean;
	total: Money | null;
};

const PERIOD_WORD = {
	day: "today's",
	week: "this week's",
	month: "this month's",
};

export function formatMoney(m: Money): string {
	const n = Math.round(Number(m.amount));
	if (m.currency === "HUF")
		return `${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Ft`;
	return `${Number(m.amount).toFixed(2)} ${m.currency}`;
}

export function roomFrom(
	review: Pick<DailyReview, "goalCheckIns">,
	goal: Goal | null,
	total: Money | null,
	today: string,
): Room | null {
	if (!goal || goal.type !== "limit") return null;
	const c = review.goalCheckIns.find(
		(x) =>
			x.type === "limit" &&
			x.goalId === goal.id &&
			x.periodStart <= today &&
			today <= x.periodEnd,
	);
	if (!c || c.type !== "limit") return null;
	const gap = Number(c.cap.amount) - Number(c.spentSoFar.amount);
	const left = Math.max(0, gap);
	const sameCurrency = total && total.currency === c.cap.currency;
	return {
		subject: c.subject,
		period: c.period,
		remaining: { amount: left.toFixed(2), currency: c.cap.currency },
		over: { amount: Math.max(0, -gap).toFixed(2), currency: c.cap.currency },
		wouldExceed: !!sameCurrency && Number(total.amount) > left,
		total: sameCurrency ? total : null,
	};
}

export function roomLine(room: Room): string {
	const left = formatMoney(room.remaining);
	const word = `${PERIOD_WORD[room.period]} ${room.subject} limit`;
	if (Number(room.remaining.amount) === 0) {
		if (Number(room.over.amount) > 0)
			return `You've used all of ${word}, and ${formatMoney(room.over)} beyond it.`;
		return `You've used all of ${word}.`;
	}
	if (room.wouldExceed && room.total)
		return `This ${formatMoney(room.total)} would take you over ${word}: ${left} left.`;
	return `${left} left of ${word}.`;
}

export function keptLine(room: Room): string | null {
	if (!room.total || Number(room.remaining.amount) === 0) return null;
	if (room.wouldExceed)
		return `That keeps you under your ${room.subject} limit, with ${formatMoney(room.remaining)} left.`;
	return `That keeps ${formatMoney(room.total)} inside your ${room.subject} limit.`;
}

export async function loadRoom(
	userId: string,
	match: GoalMatch,
	total: Money | null,
	now = new Date(),
): Promise<Room | null> {
	if (match.reason !== "limit") return null;
	const today = todayIn(now);
	await withTimeout(getReviewRange(userId, today, today), 400);
	const [row] = await db
		.select({ date: reviewCache.date, review: reviewCache.review })
		.from(reviewCache)
		.where(eq(reviewCache.userId, userId))
		.orderBy(desc(reviewCache.date))
		.limit(1);
	if (!row) return null;
	if (row.date < addDays(today, -2)) return null;
	return roomFrom(
		row.review as unknown as DailyReview,
		match.goal,
		total,
		today,
	);
}
