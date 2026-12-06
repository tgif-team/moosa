import {
	and,
	db,
	eq,
	inArray,
	settledCategories,
	transactions,
} from "@moosa/db";
import { keyOf } from "../categorise/names";
import { addDays, localParts } from "../score/util";
import { todayIn } from "./dates";
import { REVIEW_TIME_ZONE } from "./load";

/**
 * A settled day's score never changes. Its purchases' categories feed the
 * score, and an answer about a shop ("Who's this?") rewrites the category of
 * every payment there, so before that happens the categories of settled days
 * are written down here and review reads them back (`frozenCategories`).
 */

const localDay = (d: Date) =>
	localParts(d.toISOString(), REVIEW_TIME_ZONE).date;

/** Freezes the current category of those of `transactionIds` whose day has settled. */
export async function freezeSettledCategories(
	userId: string,
	transactionIds: string[],
	now: Date = new Date(),
): Promise<number> {
	if (transactionIds.length === 0) return 0;
	const today = todayIn(now);
	const rows = await db
		.select({
			id: transactions.id,
			category: transactions.category,
			occurredAt: transactions.occurredAt,
		})
		.from(transactions)
		.where(
			and(
				eq(transactions.userId, userId),
				inArray(transactions.id, transactionIds),
			),
		);
	const settled = rows.filter(
		(r) => today > addDays(localDay(r.occurredAt), 1),
	);
	if (settled.length === 0) return 0;
	const done = await db
		.insert(settledCategories)
		.values(
			settled.map((r) => ({
				transactionId: r.id,
				userId,
				category: r.category,
			})),
		)
		.onConflictDoNothing()
		.returning({ id: settledCategories.transactionId });
	return done.length;
}

/** Freezes every settled bank purchase at the shop or person `key` (call before relabelling it). */
export async function freezeSettledForKey(
	userId: string,
	key: string,
	now: Date = new Date(),
): Promise<number> {
	const rows = await db
		.select({
			id: transactions.id,
			merchantName: transactions.merchantName,
			merchantRaw: transactions.merchantRaw,
		})
		.from(transactions)
		.where(
			and(eq(transactions.userId, userId), eq(transactions.source, "bank")),
		);
	return freezeSettledCategories(
		userId,
		rows.filter((r) => keyOf(r) === key).map((r) => r.id),
		now,
	);
}

/** transactionId → the category its settled day was scored with. */
export async function frozenCategories(
	userId: string,
): Promise<Map<string, string | null>> {
	const rows = await db
		.select({
			id: settledCategories.transactionId,
			category: settledCategories.category,
		})
		.from(settledCategories)
		.where(eq(settledCategories.userId, userId));
	return new Map(rows.map((r) => [r.id, r.category]));
}
