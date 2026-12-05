import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../client";
import { calendarEvents, workouts } from "../tables/activity";
import { gymCheckins } from "../tables/gym";
import { patternRuns, patterns } from "../tables/patterns";
import { dailyScores } from "../tables/scores";
import { transactions } from "../tables/transactions";
import { buildGymMembership, buildPersona } from "./persona";

export { buildGymMembership, buildPersona, localDate } from "./persona";

/** Seed ids are global, so scope them to the user. */
function scoped(userId: string, id: string) {
	const h = createHash("sha256").update(`${userId}:${id}`).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Replaces the user's transactions (with a gym membership), calendar,
 * workouts, scores, found patterns (with their verdicts) and gym answers with the demo persona. Goals are left alone: they are what the user typed.
 */
export async function seedUser(userId: string, now = new Date()) {
	const persona = buildPersona(now);
	// The gym membership rides along with the purchases (#145).
	const purchases = [...persona.transactions, ...buildGymMembership(now)];
	await db.transaction(async (tx) => {
		for (const table of [
			transactions,
			calendarEvents,
			workouts,
			dailyScores,
			patterns,
			patternRuns,
			gymCheckins,
		]) {
			await tx.delete(table).where(eq(table.userId, userId));
		}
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
