import { db, eq, goals } from "@moosa/db";
import { type Goal, goalSchema } from "@moosa/shared";

/**
 * The user's goals, read from the goals table and mapped to the shared
 * `Goal` shape. Rows that do not match the shared schema are skipped, so a
 * malformed goal never breaks a pause.
 */
export async function getUserGoals(userId: string): Promise<Goal[]> {
	const rows = await db.select().from(goals).where(eq(goals.userId, userId));
	const result: Goal[] = [];
	for (const row of rows) {
		const parsed = goalSchema.safeParse({
			...row.details,
			id: row.id,
			type: row.type,
			originalWords: row.originalWords,
		});
		if (parsed.success) result.push(parsed.data);
	}
	return result;
}
