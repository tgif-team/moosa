import { and, checkins, db, eq, sql } from "@moosa/db";
import type {
	Checkin,
	CheckinFeel,
	CheckinTag,
	DayFeel,
	PutCheckin,
} from "@moosa/shared";

/**
 * The morning check-in (#66). Stored per user and Budapest day. The score
 * never reads it; the review reads the feel and tags (`dayFeels`) for the
 * insight and its cache key, so saving one refreshes that day's insight.
 */

type Row = typeof checkins.$inferSelect;

const toCheckin = (r: Row): Checkin => ({
	date: r.date,
	feel: r.feel,
	tags: r.tags as CheckinTag[],
	note: r.note,
	updatedAt: r.updatedAt.toISOString(),
});

export async function getCheckin(
	userId: string,
	date: string,
): Promise<Checkin | null> {
	const [row] = await db
		.select()
		.from(checkins)
		.where(and(eq(checkins.userId, userId), eq(checkins.date, date)));
	return row ? toCheckin(row) : null;
}

/** Saves the day's check-in. `note` undefined keeps the saved sentence. */
export async function saveCheckin(
	userId: string,
	date: string,
	body: PutCheckin,
): Promise<Checkin> {
	const tags = body.tags ?? [];
	const note = body.note === undefined ? undefined : body.note?.trim() || null;
	const now = new Date();
	const [row] = await db
		.insert(checkins)
		.values({
			userId,
			date,
			feel: body.feel,
			tags,
			note: note ?? null,
			updatedAt: now,
		})
		.onConflictDoUpdate({
			target: [checkins.userId, checkins.date],
			set: {
				feel: body.feel,
				tags,
				...(note === undefined ? {} : { note }),
				updatedAt: now,
			},
		})
		.returning();
	return toCheckin(row as Row);
}

export async function removeCheckin(
	userId: string,
	date: string,
): Promise<boolean> {
	const [row] = await db
		.delete(checkins)
		.where(and(eq(checkins.userId, userId), eq(checkins.date, date)))
		.returning();
	return row !== undefined;
}

/** Each day's feel and tags in [from, to], never the sentence. */
export async function dayFeels(
	userId: string,
	from: string,
	to: string,
): Promise<Map<string, DayFeel>> {
	const rows = await db
		.select({ date: checkins.date, feel: checkins.feel, tags: checkins.tags })
		.from(checkins)
		.where(
			and(
				eq(checkins.userId, userId),
				sql`${checkins.date} >= ${from}::date`,
				sql`${checkins.date} <= ${to}::date`,
			),
		);
	return new Map(
		rows.map((r) => [
			r.date,
			{ feel: r.feel as CheckinFeel, tags: r.tags as CheckinTag[] },
		]),
	);
}
