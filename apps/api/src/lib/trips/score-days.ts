/**
 * A trip's days are planned exception days for the score (#269,
 * docs/SCORE.md): each expects its share of the forecast on top of the
 * usual, and the baseline leaves them out, so a ski weekend is never
 * counted as a bad weekend. The label is the kind "trip", never the title.
 */

import { and, db, eq, sql, trips } from "@moosa/db";
import { tripLineSchema } from "@moosa/shared";
import { z } from "zod";
import type { ExceptionDay } from "../score/index";
import { forecastTotal, spanOf } from "./forecast";
import { addDaysTo } from "./rules";

export type TripSpan = { from: string; to: string; forecast: number };

/** Pure: one exception day per trip day, the forecast spread evenly. */
export function tripExceptionDays(spans: readonly TripSpan[]): ExceptionDay[] {
	const out: ExceptionDay[] = [];
	for (const t of spans) {
		const { days } = spanOf(t.from, t.to);
		const extra = Math.round(t.forecast / days);
		for (let d = t.from; d <= t.to; d = addDaysTo(d, 1))
			out.push({ date: d, label: "trip", expectedExtra: extra });
	}
	return out;
}

/** The user's trips touching [from, to], as exception days. */
export async function loadTripDays(
	userId: string,
	from: string,
	to: string,
): Promise<ExceptionDay[]> {
	const rows = await db
		.select({ from: trips.from, to: trips.to, lines: trips.lines })
		.from(trips)
		.where(
			and(
				eq(trips.userId, userId),
				sql`${trips.to} >= ${from}`,
				sql`${trips.from} <= ${to}`,
			),
		);
	return tripExceptionDays(
		rows.map((r) => ({
			from: r.from,
			to: r.to,
			forecast: forecastTotal(z.array(tripLineSchema).catch([]).parse(r.lines)),
		})),
	).filter((d) => d.date >= from && d.date <= to);
}

/** Calendar exceptions first (one per day); trip days fill the rest. */
export function withTripDays(
	found: ExceptionDay[],
	tripDays: readonly ExceptionDay[] | undefined,
): ExceptionDay[] {
	if (!tripDays?.length) return found;
	const taken = new Set(found.map((e) => e.date));
	return [...found, ...tripDays.filter((d) => !taken.has(d.date))].sort(
		(a, b) => a.date.localeCompare(b.date),
	);
}
