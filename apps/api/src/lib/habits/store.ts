// Habits the AI noticed (#46), stored per user. Built once from the stored
// purchases; confirmed ones feed the review and Pause context.
import { and, db, eq, noticedHabits, sql } from "@moosa/db";
import {
	NOTICED_HABIT_LIMITS,
	type NoticedHabit,
	type NoticedHabitAnswer,
	noticedHabitKindSchema,
} from "@moosa/shared";
import { coveredPeriods, history } from "../import/history";
import { getUserGoals } from "../pause/goals";
import { aiUsesPurchaseDetails } from "../settings";
import { type HabitAsker, noticeHabits } from "./phrase";

type Row = typeof noticedHabits.$inferSelect;

const toWire = (r: Row): NoticedHabit => ({
	id: r.id,
	kind: noticedHabitKindSchema.catch("other").parse(r.kind),
	text: r.text,
	evidence: r.evidence,
	answer: r.answer === "yes" || r.answer === "no" ? r.answer : null,
});

const rowsOf = (userId: string) =>
	db.query.noticedHabits.findMany({
		where: (h, { eq }) => eq(h.userId, userId),
		orderBy: (h, { asc }) => [asc(h.position), asc(h.createdAt)],
	});

/**
 * The user's noticed habits. Builds them the first time (or with `refresh`);
 * answered ones are kept on a rebuild and their facts are not asked again.
 */
export async function noticedHabitsFor(
	userId: string,
	{ refresh = false, ask }: { refresh?: boolean; ask?: HabitAsker } = {},
): Promise<NoticedHabit[]> {
	const existing = await rowsOf(userId);
	if (existing.length && !refresh)
		return existing.slice(0, NOTICED_HABIT_LIMITS.maxItems).map(toWire);

	const answered = existing.filter((r) => r.answer !== null);
	const room = NOTICED_HABIT_LIMITS.maxItems - answered.length;
	const [rows, periods, goals, ai] = await Promise.all([
		history(userId),
		coveredPeriods(userId),
		getUserGoals(userId),
		aiUsesPurchaseDetails(userId),
	]);
	const taken = new Set(answered.map((r) => r.factKey));
	const { items } =
		room > 0
			? await noticeHabits(rows, periods, goals, { ai, ask, exclude: taken })
			: { items: [] };

	await db.transaction(async (tx) => {
		await tx
			.delete(noticedHabits)
			.where(
				and(
					eq(noticedHabits.userId, userId),
					sql`${noticedHabits.answer} is null`,
				),
			);
		const fresh = items.slice(0, Math.max(0, room));
		if (fresh.length)
			await tx
				.insert(noticedHabits)
				.values(
					fresh.map((h, i) => ({
						userId,
						factKey: h.key,
						kind: h.kind,
						text: h.text,
						evidence: h.evidence,
						position: answered.length + i,
					})),
				)
				.onConflictDoNothing();
	});
	return (await rowsOf(userId))
		.slice(0, NOTICED_HABIT_LIMITS.maxItems)
		.map(toWire);
}

export async function answerHabit(
	userId: string,
	id: string,
	answer: NoticedHabitAnswer,
): Promise<NoticedHabit | null> {
	const [row] = await db
		.update(noticedHabits)
		.set({ answer })
		.where(and(eq(noticedHabits.id, id), eq(noticedHabits.userId, userId)))
		.returning();
	return row ? toWire(row) : null;
}

/**
 * Habits the user confirmed, for the review insight and the Pause question.
 * Callers pass them to the AI only while the user lets it read their
 * purchase details.
 */
export async function confirmedHabits(userId: string): Promise<string[]> {
	const rows = await db.query.noticedHabits.findMany({
		where: (h, { and, eq }) => and(eq(h.userId, userId), eq(h.answer, "yes")),
		orderBy: (h, { asc }) => asc(h.position),
	});
	return rows.map((r) => r.text);
}
