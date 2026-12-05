import {
	and,
	db,
	desc,
	eq,
	or,
	purchaseChecks,
	purchaseReflections,
	type SQL,
	sql,
} from "@moosa/db";
import type {
	PauseHistoryItem,
	PurchaseCheckRequest,
	ReflectionsQuery,
	StoredReflection,
} from "@moosa/shared";
import type { PauseQuestion } from "./question";
import type { PastReflection } from "./rules";

/** Calendar days ("date", "from", "to") are read in this zone. */
export const PAUSE_TIME_ZONE = "Europe/Budapest";

const localDay = (tz: string) =>
	sql`(${purchaseChecks.createdAt} at time zone ${tz})::date`;

export async function createCheck(
	userId: string,
	site: string,
	req: PurchaseCheckRequest,
	q: PauseQuestion,
) {
	const [row] = await db
		.insert(purchaseChecks)
		.values({
			userId,
			site,
			pageTitle: req.pageTitle,
			items: req.items,
			total: req.total,
			category: q.category,
			alignment: q.alignment,
			question: q.question,
			goalWords: q.goalWords,
			questionSource: q.source,
		})
		.returning({ id: purchaseChecks.id });
	return row;
}

/** Earlier reflected pauses on the same category or site, newest first. */
export async function loadSimilarHistory(
	userId: string,
	category: string,
	site: string,
	limit = 10,
): Promise<PastReflection[]> {
	const rows = await db
		.select({
			category: purchaseChecks.category,
			site: purchaseChecks.site,
			decision: purchaseReflections.decision,
			reason: purchaseReflections.reason,
			createdAt: purchaseReflections.createdAt,
		})
		.from(purchaseReflections)
		.innerJoin(
			purchaseChecks,
			eq(purchaseChecks.id, purchaseReflections.checkId),
		)
		.where(
			and(
				eq(purchaseReflections.userId, userId),
				category === "other"
					? eq(purchaseChecks.site, site)
					: or(
							eq(purchaseChecks.category, category),
							eq(purchaseChecks.site, site),
						),
			),
		)
		.orderBy(desc(purchaseReflections.createdAt))
		.limit(limit);
	return rows;
}

export async function findOwnCheck(userId: string, checkId: string) {
	const [row] = await db
		.select({ id: purchaseChecks.id })
		.from(purchaseChecks)
		.where(
			and(eq(purchaseChecks.id, checkId), eq(purchaseChecks.userId, userId)),
		);
	return row ?? null;
}

/** Inserts the one reflection for a check; null if it already has one. */
export async function insertReflection(
	userId: string,
	checkId: string,
	reason: string,
	decision: "continued" | "left",
): Promise<(StoredReflection & { checkId: string }) | null> {
	const [row] = await db
		.insert(purchaseReflections)
		.values({ userId, checkId, reason, decision })
		.onConflictDoNothing({ target: purchaseReflections.checkId })
		.returning();
	if (!row) return null;
	return {
		checkId: row.checkId,
		reason: row.reason,
		decision: row.decision,
		createdAt: row.createdAt.toISOString(),
	};
}

export async function listChecks(
	userId: string,
	q: ReflectionsQuery,
	tz = PAUSE_TIME_ZONE,
): Promise<PauseHistoryItem[]> {
	const where: SQL[] = [eq(purchaseChecks.userId, userId)];
	if (q.date) where.push(sql`${localDay(tz)} = ${q.date}::date`);
	if (q.from) where.push(sql`${localDay(tz)} >= ${q.from}::date`);
	if (q.to) where.push(sql`${localDay(tz)} <= ${q.to}::date`);
	if (q.site) where.push(eq(purchaseChecks.site, q.site.toLowerCase()));
	if (q.category) where.push(eq(purchaseChecks.category, q.category));
	const rows = await db
		.select({ check: purchaseChecks, reflection: purchaseReflections })
		.from(purchaseChecks)
		.leftJoin(
			purchaseReflections,
			eq(purchaseReflections.checkId, purchaseChecks.id),
		)
		.where(and(...where))
		.orderBy(desc(purchaseChecks.createdAt))
		.limit(q.limit);
	return rows.map(({ check: c, reflection: r }) => ({
		checkId: c.id,
		site: c.site,
		pageTitle: c.pageTitle,
		items: c.items,
		total: c.total ?? null,
		category: c.category,
		alignment: c.alignment,
		question: c.question,
		goalWords: c.goalWords,
		createdAt: c.createdAt.toISOString(),
		reflection: r
			? {
					reason: r.reason,
					decision: r.decision,
					createdAt: r.createdAt.toISOString(),
				}
			: null,
	}));
}

export type DayReflection = {
	checkId: string;
	site: string;
	category: string;
	alignment: "aligned" | "neutral" | "off_goal";
	total: { amount: string; currency: string } | null;
	goalWords: string | null;
	reason: string;
	decision: "continued" | "left";
	reflectedAt: string;
};

/**
 * Hook for the daily score engine (issue #9): every reflection the user
 * made on one local calendar day, oldest first. Pauses without a
 * reflection are left out (nothing was decided).
 */
export async function getReflectionsForDay(
	userId: string,
	date: string,
	tz = PAUSE_TIME_ZONE,
): Promise<DayReflection[]> {
	const rows = await db
		.select({ check: purchaseChecks, reflection: purchaseReflections })
		.from(purchaseReflections)
		.innerJoin(
			purchaseChecks,
			eq(purchaseChecks.id, purchaseReflections.checkId),
		)
		.where(
			and(
				eq(purchaseReflections.userId, userId),
				sql`(${purchaseReflections.createdAt} at time zone ${tz})::date = ${date}::date`,
			),
		)
		.orderBy(purchaseReflections.createdAt);
	return rows.map(({ check: c, reflection: r }) => ({
		checkId: c.id,
		site: c.site,
		category: c.category,
		alignment: c.alignment,
		total: c.total ?? null,
		goalWords: c.goalWords,
		reason: r.reason,
		decision: r.decision,
		reflectedAt: r.createdAt.toISOString(),
	}));
}

/**
 * Every reflection the user made from local day `from` through `to`
 * (inclusive), oldest first. Same shape as `getReflectionsForDay`; used by
 * the daily review (issue #10), which needs the whole score window.
 */
export async function getReflectionsInRange(
	userId: string,
	from: string,
	to: string,
	tz = PAUSE_TIME_ZONE,
): Promise<DayReflection[]> {
	const day = sql`(${purchaseReflections.createdAt} at time zone ${tz})::date`;
	const rows = await db
		.select({ check: purchaseChecks, reflection: purchaseReflections })
		.from(purchaseReflections)
		.innerJoin(
			purchaseChecks,
			eq(purchaseChecks.id, purchaseReflections.checkId),
		)
		.where(
			and(
				eq(purchaseReflections.userId, userId),
				sql`${day} >= ${from}::date`,
				sql`${day} <= ${to}::date`,
			),
		)
		.orderBy(purchaseReflections.createdAt, purchaseReflections.id);
	return rows.map(({ check: c, reflection: r }) => ({
		checkId: c.id,
		site: c.site,
		category: c.category,
		alignment: c.alignment,
		total: c.total ?? null,
		goalWords: c.goalWords,
		reason: r.reason,
		decision: r.decision,
		reflectedAt: r.createdAt.toISOString(),
	}));
}
