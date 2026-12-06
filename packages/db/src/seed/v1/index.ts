import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../../client";
import { calendarEvents, workouts } from "../../tables/activity";
import { goals } from "../../tables/goals";
import { gymCheckins } from "../../tables/gym";
import { noticedHabits } from "../../tables/habits";
import { moosaMessages } from "../../tables/moosa";
import { nudgeChoices } from "../../tables/nudge-choices";
import { patternRuns, patterns } from "../../tables/patterns";
import { importRuns } from "../../tables/profile";
import {
	purchaseChecks,
	purchaseReflections,
} from "../../tables/purchase-check";
import { reviewCache } from "../../tables/review-cache";
import { dailyScores } from "../../tables/scores";
import { transactions } from "../../tables/transactions";
import { trips } from "../../tables/trips";
import { buildGymMembership, buildPersona } from "./persona";

export { buildGymMembership, buildPersona, localDate } from "./persona";

/** Seed ids are global, so scope them to the user. */
export function scoped(userId: string, id: string) {
	const h = createHash("sha256").update(`${userId}:${id}`).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Puts the user back to the demo persona, the same state on every run (#143):
 * transactions (with a gym membership, #145), calendar, workouts and exactly
 * two goals (limit, delivery, 6 500 Ft a week; save toward a Japan trip,
 * #272) come from the persona.
 * Everything a rehearsal leaves behind is cleared: scores and cached reviews,
 * found patterns (with their verdicts), gym answers, Pause checks and
 * reflections, Moosa messages (so the 2-a-day nudge limit starts again),
 * noticed habits and import runs. Purchase context, stored AI goal decisions
 * and hard-day decisions go with the transactions (cascade). The account's
 * own goals are replaced, not kept: any other goal or cap changes the score.
 * Settings, onboarding answers and push tokens stay.
 */
/** #240: how long ago the Japan goal was set. */
export const JAPAN_WEEKS = 8;

export async function seedUser(userId: string, now = new Date()) {
	const persona = buildPersona(now);
	// The gym membership rides along with the purchases (#145).
	const purchases = [...persona.transactions, ...buildGymMembership(now)];
	await db.transaction(async (tx) => {
		for (const table of [
			moosaMessages,
			purchaseReflections,
			purchaseChecks,
			noticedHabits,
			reviewCache,
			trips,
			goals,
			transactions,
			importRuns,
			calendarEvents,
			workouts,
			dailyScores,
			patterns,
			patternRuns,
			gymCheckins,
			nudgeChoices,
		]) {
			await tx.delete(table).where(eq(table.userId, userId));
		}
		const { type, originalWords, ...details } = persona.goal;
		const {
			type: saveType,
			originalWords: saveWords,
			...saveDetails
		} = persona.saveGoal;
		await tx.insert(goals).values([
			{
				id: scoped(userId, "goal-delivery"),
				userId,
				type,
				originalWords,
				details,
			},
			// #272: the goal the Tuesday nudge speaks to.
			{
				id: scoped(userId, "goal-japan"),
				userId,
				// #240: set eight weeks ago, so the weekly transfers to her
				// Japan pocket (v2 seed) count toward it.
				createdAt: new Date(now.getTime() - JAPAN_WEEKS * 7 * 86_400_000),
				type: saveType,
				originalWords: saveWords,
				details: saveDetails,
			},
		]);
		await tx.insert(transactions).values(
			purchases.map(({ money, ...t }) => ({
				...t,
				id: scoped(userId, t.id),
				userId,
				amount: money.amount,
				currency: money.currency,
				occurredAt: new Date(t.occurredAt),
			})),
		);
		await tx.insert(calendarEvents).values(
			persona.calendarEvents.map((e) => ({
				...e,
				id: scoped(userId, e.id),
				userId,
				startsAt: new Date(e.startsAt),
				endsAt: new Date(e.endsAt),
			})),
		);
		await tx.insert(workouts).values(
			persona.workouts.map((w) => ({
				...w,
				id: scoped(userId, w.id),
				userId,
				startedAt: new Date(w.startedAt),
				endedAt: new Date(w.endedAt),
			})),
		);
	});
	return {
		transactions: purchases.length,
		calendarEvents: persona.calendarEvents.length,
		workouts: persona.workouts.length,
	};
}
