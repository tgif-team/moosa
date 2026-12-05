import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../client";
import { calendarEvents, workouts } from "../tables/activity";
import { goals } from "../tables/goals";
import { noticedHabits } from "../tables/habits";
import { moosaMessages } from "../tables/moosa";
import { patternRuns, patterns } from "../tables/patterns";
import { importRuns } from "../tables/profile";
import { purchaseChecks, purchaseReflections } from "../tables/purchase-check";
import { reviewCache } from "../tables/review-cache";
import { dailyScores } from "../tables/scores";
import { transactions } from "../tables/transactions";
import { buildPersona } from "./persona";

export { buildPersona, localDate } from "./persona";

/** Seed ids are global, so scope them to the user. */
function scoped(userId: string, id: string) {
	const h = createHash("sha256").update(`${userId}:${id}`).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Puts the user back to the demo persona, the same state on every run (#143):
 * transactions, calendar, workouts and exactly one goal (limit, delivery,
 * 10 000 Ft a week) come from the persona. Everything a rehearsal leaves
 * behind is cleared: scores and cached reviews, found patterns (with their
 * verdicts), Pause checks and reflections, Moosa messages (so the 2-a-day
 * nudge limit starts again), noticed habits and import runs. Purchase
 * context and stored AI goal decisions go with the transactions (cascade).
 * The account's own goals are replaced, not kept: any other goal or cap
 * changes the score. Settings, onboarding answers and push tokens stay.
 */
export async function seedUser(userId: string, now = new Date()) {
	const persona = buildPersona(now);
	await db.transaction(async (tx) => {
		for (const table of [
			moosaMessages,
			purchaseReflections,
			purchaseChecks,
			noticedHabits,
			reviewCache,
			goals,
			transactions,
			importRuns,
			calendarEvents,
			workouts,
			dailyScores,
			patterns,
			patternRuns,
		]) {
			await tx.delete(table).where(eq(table.userId, userId));
		}
		const { type, originalWords, ...details } = persona.goal;
		await tx.insert(goals).values({
			id: scoped(userId, "goal-delivery"),
			userId,
			type,
			originalWords,
			details,
		});
		await tx.insert(transactions).values(
			persona.transactions.map(({ money, ...t }) => ({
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
		transactions: persona.transactions.length,
		calendarEvents: persona.calendarEvents.length,
		workouts: persona.workouts.length,
	};
}
