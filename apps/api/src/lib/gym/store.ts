import {
	and,
	db,
	desc,
	eq,
	gymCheckins,
	moosaMessages,
	sql,
	transactions,
	workouts,
} from "@moosa/db";
import type { GymAnswer, GymWeek, WorkoutToday } from "@moosa/shared";
import { findGymMembership, type GymMembership } from "./membership";
import { costLine, localDay, noneStreak } from "./week";

const DAY_MS = 86_400_000;
/** Enough history for three monthly payments. */
const MEMBERSHIP_LOOKBACK_DAYS = 100;

/** The user's gym membership, read from their purchases. */
export async function membershipOf(
	userId: string,
	now = new Date(),
): Promise<GymMembership> {
	const rows = await db
		.select({
			amount: transactions.amount,
			currency: transactions.currency,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(
			sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${new Date(now.getTime() - MEMBERSHIP_LOOKBACK_DAYS * DAY_MS)} and ${transactions.occurredAt} <= ${now}`,
		);
	return findGymMembership(rows, now);
}

/** Today's workouts (local day), with where each came from. */
async function todaysWorkouts(userId: string, now: Date) {
	const rows = await db
		.select({
			id: workouts.id,
			source: workouts.source,
			startedAt: workouts.startedAt,
		})
		.from(workouts)
		.where(
			sql`${workouts.userId} = ${userId} and ${workouts.startedAt} >= ${new Date(now.getTime() - 2 * DAY_MS)} and ${workouts.startedAt} < ${new Date(now.getTime() + 2 * DAY_MS)}`,
		);
	const today = localDay(now);
	return rows.filter((r) => localDay(r.startedAt) === today);
}

export async function workoutToday(
	userId: string,
	now = new Date(),
): Promise<WorkoutToday> {
	const [membership, rows] = await Promise.all([
		membershipOf(userId, now),
		todaysWorkouts(userId, now),
	]);
	return {
		...membership,
		trained: rows.some((r) => r.source === "user")
			? "user"
			: rows.length > 0
				? "recorded"
				: null,
	};
}

/**
 * "Trained today": one workout row from the user, so the score's workout
 * feature reads the day as a training day. Tapping twice adds nothing.
 */
export async function markTrained(userId: string, now = new Date()) {
	const rows = await todaysWorkouts(userId, now);
	if (!rows.some((r) => r.source === "user"))
		await db
			.insert(workouts)
			.values({ userId, startedAt: now, endedAt: now, source: "user" });
	return workoutToday(userId, now);
}

/** Undo: removes only the user's own tap for today, never a recorded workout. */
export async function unmarkTrained(userId: string, now = new Date()) {
	const mine = (await todaysWorkouts(userId, now)).filter(
		(r) => r.source === "user",
	);
	for (const r of mine) await db.delete(workouts).where(eq(workouts.id, r.id));
	return workoutToday(userId, now);
}

/** How many nudges Moosa sent today (local day), for the daily limit. */
export async function nudgesToday(userId: string, now = new Date()) {
	const rows = await db
		.select({ createdAt: moosaMessages.createdAt })
		.from(moosaMessages)
		.where(
			sql`${moosaMessages.userId} = ${userId} and ${moosaMessages.kind} = 'nudge' and ${moosaMessages.createdAt} >= ${new Date(now.getTime() - DAY_MS - 3_600_000)}`,
		);
	const today = localDay(now);
	return rows.filter((r) => localDay(r.createdAt) === today).length;
}

/**
 * Claims this week's question for the user. True only for the first claim,
 * so a timer that ticks twice, or two servers, ask once.
 */
export async function claimWeek(
	userId: string,
	week: string,
	now = new Date(),
): Promise<boolean> {
	const rows = await db
		.insert(gymCheckins)
		.values({ userId, weekStart: week, askedAt: now })
		.onConflictDoUpdate({
			target: [gymCheckins.userId, gymCheckins.weekStart],
			set: { askedAt: now },
			// A week already asked, or already answered in the app, stays as it is.
			setWhere: sql`${gymCheckins.askedAt} is null and ${gymCheckins.answer} is null`,
		})
		.returning({ week: gymCheckins.weekStart });
	return rows.length > 0;
}

export async function gymWeek(
	userId: string,
	week: string,
	now = new Date(),
): Promise<GymWeek> {
	const [row] = await db
		.select({ answer: gymCheckins.answer })
		.from(gymCheckins)
		.where(
			and(eq(gymCheckins.userId, userId), eq(gymCheckins.weekStart, week)),
		);
	const membership = await membershipOf(userId, now);
	return {
		week,
		answer: row?.answer ?? null,
		potentiallyTrains: membership.potentiallyTrains,
		line: null,
	};
}

/**
 * Stores the answer. After the third "Not this week" in a row, and only the
 * first time ever, the reply carries the one calm line about the cost.
 */
export async function answerWeek(
	userId: string,
	week: string,
	answer: GymAnswer,
	now = new Date(),
): Promise<GymWeek> {
	await db
		.insert(gymCheckins)
		.values({ userId, weekStart: week, answer, answeredAt: now })
		.onConflictDoUpdate({
			target: [gymCheckins.userId, gymCheckins.weekStart],
			set: { answer, answeredAt: now },
		});
	const membership = await membershipOf(userId, now);
	let line: string | null = null;
	if (answer === "none" && membership.monthlyCost) {
		const answered = await db
			.select({ answer: gymCheckins.answer })
			.from(gymCheckins)
			.where(
				and(
					eq(gymCheckins.userId, userId),
					sql`${gymCheckins.answer} is not null`,
				),
			)
			.orderBy(desc(gymCheckins.weekStart))
			.limit(3);
		const newest = answered.map((r) => r.answer as GymAnswer);
		if (noneStreak(newest)) {
			// Marked in one statement, so it can be said once however often
			// the answer is sent.
			const marked = await db
				.update(gymCheckins)
				.set({ costLineAt: now })
				.where(
					sql`${gymCheckins.userId} = ${userId} and ${gymCheckins.weekStart} = ${week} and not exists (select 1 from ${gymCheckins} g where g.user_id = ${userId} and g.cost_line_at is not null)`,
				)
				.returning({ week: gymCheckins.weekStart });
			if (marked.length > 0) line = costLine(membership.monthlyCost);
		}
	}
	return {
		week,
		answer,
		potentiallyTrains: membership.potentiallyTrains,
		line,
	};
}

/**
 * For the demo only: this week counts as asked and unanswered again. With
 * `primeStreak`, the two weeks before hold "Not this week" and the cost line
 * may be said again, so one more "Not this week" shows it on stage.
 */
export async function resetWeekForDemo(
	userId: string,
	week: string,
	weeksBefore: string[],
	now = new Date(),
) {
	await db.transaction(async (tx) => {
		await tx
			.insert(gymCheckins)
			.values({ userId, weekStart: week, askedAt: now })
			.onConflictDoUpdate({
				target: [gymCheckins.userId, gymCheckins.weekStart],
				set: { askedAt: now, answer: null, answeredAt: null, costLineAt: null },
			});
		if (weeksBefore.length === 0) return;
		await tx
			.update(gymCheckins)
			.set({ costLineAt: null })
			.where(eq(gymCheckins.userId, userId));
		for (const w of weeksBefore)
			await tx
				.insert(gymCheckins)
				.values({
					userId,
					weekStart: w,
					askedAt: now,
					answer: "none",
					answeredAt: now,
				})
				.onConflictDoUpdate({
					target: [gymCheckins.userId, gymCheckins.weekStart],
					set: { answer: "none", answeredAt: now, costLineAt: null },
				});
	});
}
