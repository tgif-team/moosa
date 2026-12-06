// Habits the AI noticed (#46), stored per user. Built once from the stored
// purchases; confirmed ones feed the review and Pause context.
import { and, db, eq, noticedHabits, sql } from "@moosa/db";
import {
	NOTICED_HABIT_LIMITS,
	type NoticedHabit,
	type NoticedHabitAnswer,
	noticedHabitKindSchema,
} from "@moosa/shared";
import { coveredPeriods, spending } from "../import/history";
import { hiddenKeys, maskPeople } from "../money/store";
import { getUserGoals } from "../pause/goals";
import { aiUsesPurchaseDetails } from "../settings";
import { budapestWeekday, habitFitsDay } from "./day";
import { type HabitAsker, noticeHabits } from "./phrase";

type Row = typeof noticedHabits.$inferSelect;

const toWire = (r: Row): NoticedHabit => ({
	id: r.id,
	kind: noticedHabitKindSchema.catch("other").parse(r.kind),
	text: r.text,
	evidence: r.evidence,
	answer: r.answer === "yes" || r.answer === "no" ? r.answer : null,
});

type Reader = Pick<typeof db, "query">;

const rowsOf = (userId: string, from: Reader = db) =>
	from.query.noticedHabits.findMany({
		where: (h, { eq }) => eq(h.userId, userId),
		orderBy: (h, { asc }) => [asc(h.position), asc(h.createdAt)],
	});

export const habitRows = (userId: string) => rowsOf(userId);

const shown = (rows: Row[]) =>
	rows.slice(0, NOTICED_HABIT_LIMITS.maxItems).map(toWire);

/** A rebuild asks the AI again, so at most one per user this often. */
const REFRESH_EVERY_MS = 10 * 60_000;
const lastRefresh = new Map<string, number>();
const cooling = (userId: string, now: number) =>
	now - (lastRefresh.get(userId) ?? Number.NEGATIVE_INFINITY) <
	REFRESH_EVERY_MS;

/**
 * The user's noticed habits. Builds them the first time (or with `refresh`,
 * at most once in ten minutes); answered ones are kept on a rebuild and
 * their facts are not asked again. One build per user at a time: a second
 * call waits for it and returns what it stored.
 */
export async function noticedHabitsFor(
	userId: string,
	{ refresh = false, ask }: { refresh?: boolean; ask?: HabitAsker } = {},
): Promise<NoticedHabit[]> {
	const rebuild = (rows: Row[]) =>
		!rows.length || (refresh && !cooling(userId, Date.now()));
	const before = await rowsOf(userId);
	if (!rebuild(before)) return shown(before);

	return db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext('noticed_habits'), hashtext(${userId}))`,
		);
		const existing = await rowsOf(userId, tx);
		if (!rebuild(existing)) return shown(existing);
		if (refresh) lastRefresh.set(userId, Date.now());

		const answered = existing.filter((r) => r.answer !== null);
		const room = refresh
			? NOTICED_HABIT_LIMITS.refreshItems
			: NOTICED_HABIT_LIMITS.maxItems - answered.length;
		const [rows, periods, goals, ai] = await Promise.all([
			// #199: a private person's name never reaches the AI.
			Promise.all([spending(userId), hiddenKeys(userId)]).then(
				([all, hidden]) => maskPeople(all, hidden),
			),
			coveredPeriods(userId),
			getUserGoals(userId),
			aiUsesPurchaseDetails(userId),
		]);
		const taken = new Set(answered.map((r) => r.factKey));
		const { items } =
			room > 0
				? await noticeHabits(rows, periods, goals, { ai, ask, exclude: taken })
				: { items: [] };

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
		return shown(await rowsOf(userId, tx));
	});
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
	return (await confirmedHabitRows(userId)).map((r) => r.text);
}

/**
 * Confirmed habits that fit the day of `at` (#188): a habit tied to another
 * weekday, or to the weekend on a weekday, is left out.
 */
export async function confirmedHabitsOn(
	userId: string,
	at: Date,
): Promise<string[]> {
	const day = budapestWeekday(at);
	const rows = await db.query.noticedHabits.findMany({
		columns: { text: true, factKey: true },
		where: (h, { and, eq }) => and(eq(h.userId, userId), eq(h.answer, "yes")),
		orderBy: (h, { asc }) => asc(h.position),
	});
	return rows.filter((r) => habitFitsDay(r.factKey, day)).map((r) => r.text);
}

/** The same, with their ids (the review cache keys on them). */
export function confirmedHabitRows(
	userId: string,
): Promise<{ id: string; text: string }[]> {
	return db.query.noticedHabits.findMany({
		columns: { id: true, text: true },
		where: (h, { and, eq }) => and(eq(h.userId, userId), eq(h.answer, "yes")),
		orderBy: (h, { asc }) => asc(h.position),
	});
}
