import { accountDeletions, db, eq } from "@moosa/db";

// Who is waiting for "Delete my data" (#120). Kept apart from
// account-deletion.ts so background jobs can ask without importing the
// chat service.

export type PendingDeletion = typeof accountDeletions.$inferSelect;

export async function pendingDeletion(
	me: string,
): Promise<PendingDeletion | null> {
	const [row] = await db
		.select()
		.from(accountDeletions)
		.where(eq(accountDeletions.userId, me));
	return row ?? null;
}

export const isPendingDeletion = async (me: string) =>
	(await pendingDeletion(me)) !== null;

/** Everyone waiting for deletion: background jobs leave them alone. */
export async function pendingDeletionIds(): Promise<Set<string>> {
	const rows = await db
		.select({ userId: accountDeletions.userId })
		.from(accountDeletions);
	return new Set(rows.map((r) => r.userId));
}
