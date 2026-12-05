import { and, db, eq, goals as table } from "@moosa/db";
import { type CreateGoal, type Goal, goalSchema } from "@moosa/shared";

export const MAX_GOALS = 3;

// `type` and `originalWords` are columns; every other field lives in `details`.
export const toRow = ({ type, originalWords, ...details }: CreateGoal) => ({
	type,
	originalWords,
	details,
});

export const toWire = (row: typeof table.$inferSelect) =>
	goalSchema.safeParse({
		...row.details,
		id: row.id,
		type: row.type,
		originalWords: row.originalWords,
	});

const mine = (user: string, goal: string) =>
	and(eq(table.id, goal), eq(table.userId, user));

export async function addGoal(userId: string, goal: CreateGoal): Promise<Goal> {
	const [row] = await db
		.insert(table)
		.values({ ...toRow(goal), userId })
		.returning();
	return toWire(row as typeof table.$inferSelect).data as Goal;
}

export async function updateGoal(
	userId: string,
	id: string,
	goal: CreateGoal,
): Promise<Goal | null> {
	const [row] = await db
		.update(table)
		.set(toRow(goal))
		.where(mine(userId, id))
		.returning();
	return row ? (toWire(row).data as Goal) : null;
}

export async function removeGoal(userId: string, id: string): Promise<boolean> {
	const [row] = await db.delete(table).where(mine(userId, id)).returning();
	return row !== undefined;
}
