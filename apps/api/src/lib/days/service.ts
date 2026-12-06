/**
 * "Your days" (#239): reads the user's calendar, workouts and purchases and
 * puts them side by side, with each day's plan in short (#268). Titles leave
 * the server only to the user's own app; nothing here calls the AI.
 */

import {
	calendarEvents,
	db,
	eq,
	type SQLWrapper,
	sql,
	transactions,
	workouts,
} from "@moosa/db";
import {
	type DaysResponse,
	type Pattern,
	PLAN_DAYS_AHEAD,
	patternTitle,
	type SourceGiftsResponse,
} from "@moosa/shared";
import { fetchCalendar } from "../calendar/fetch";
import { refreshStaleCalendars } from "../calendar/store";
import { patternService } from "../patterns/default";
import { historyOf } from "../patterns/rows";
import type { PatternService } from "../patterns/service";
import { LOOKBACK_DAYS, localDay, shiftDay } from "../patterns/similar";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";
import { buildDay, mainCurrency } from "./build";
import { compareDays } from "./compare";
import { compose, type StoredPlan, summaryOf } from "./compose";
import { type EventLike, historyFrom } from "./estimate";
import { type SourceCounts, sourceGifts } from "./gifts";
import { firstDayOf, sourcedEvents, storedPlans } from "./plan";

export type DaysDeps = {
	loadRaw: (userId: string, from: string, to: string) => Promise<RawWindow>;
	patterns: Pick<PatternService, "list">;
	counts: (userId: string) => Promise<Omit<SourceCounts, "historyDays">[]>;
	/** The first day with any calendar event or purchase, ever. */
	firstDay: (userId: string) => Promise<string | null>;
	/** Stored plans on [from, to], by day. */
	plans: (
		userId: string,
		from: string,
		to: string,
	) => Promise<Map<string, StoredPlan>>;
	/** Events with their source, Moosa-added ones shown once. */
	sourced: <T extends EventLike>(userId: string, events: T[]) => Promise<T[]>;
	now: () => Date;
};

/** Events, workouts and purchases Moosa holds per connection. */
const count = () => sql<number>`count(*)`.mapWith(Number);
// Raw aggregates come back as text; read them as dates here.
const min = (c: SQLWrapper) => sql<string | null>`min(${c})`;
const max = (c: SQLWrapper) => sql<string | null>`max(${c})`;

async function dbCounts(
	userId: string,
): Promise<Omit<SourceCounts, "historyDays">[]> {
	const range = (lo: string | null, hi: string | null) => ({
		from: lo ? localDay(new Date(lo)) : null,
		to: hi ? localDay(new Date(hi)) : null,
	});
	const [cal] = await db
		.select({
			n: count(),
			lo: min(calendarEvents.startsAt),
			hi: max(calendarEvents.startsAt),
		})
		.from(calendarEvents)
		.where(eq(calendarEvents.userId, userId));
	const [gym] = await db
		.select({
			n: count(),
			lo: min(workouts.startedAt),
			hi: max(workouts.startedAt),
		})
		.from(workouts)
		.where(eq(workouts.userId, userId));
	const bySource = await db
		.select({
			source: transactions.source,
			n: count(),
			lo: min(transactions.occurredAt),
			hi: max(transactions.occurredAt),
		})
		.from(transactions)
		.where(eq(transactions.userId, userId))
		.groupBy(transactions.source);
	const tx = (source: string) => bySource.find((r) => r.source === source);
	const bank = tx("bank");
	const statement = tx("import");
	return [
		{
			source: "calendar",
			items: cal?.n ?? 0,
			...range(cal?.lo ?? null, cal?.hi ?? null),
		},
		{
			source: "workouts",
			items: gym?.n ?? 0,
			...range(gym?.lo ?? null, gym?.hi ?? null),
		},
		{
			source: "bank",
			items: bank?.n ?? 0,
			...range(bank?.lo ?? null, bank?.hi ?? null),
		},
		{
			source: "statement",
			items: statement?.n ?? 0,
			...range(statement?.lo ?? null, statement?.hi ?? null),
		},
	];
}

export function makeDaysService(overrides: Partial<DaysDeps> = {}) {
	const deps: DaysDeps = {
		loadRaw: async (userId, from, to) => {
			await refreshStaleCalendars(userId, { fetcher: fetchCalendar });
			return loadRawWindow(userId, from, to);
		},
		patterns: patternService,
		counts: dbCounts,
		firstDay: firstDayOf,
		plans: storedPlans,
		sourced: sourcedEvents,
		now: () => new Date(),
		...overrides,
	};

	/** Patterns are an extra: the days still show without them. */
	async function patternsOrNone(userId: string) {
		try {
			return await deps.patterns.list(userId);
		} catch {
			console.warn("[days] patterns not read");
			return { patterns: [] as Pattern[], learning: true };
		}
	}

	return {
		async days(
			userId: string,
			query: { to?: string; count: number },
		): Promise<DaysResponse> {
			const now = deps.now();
			const today = todayIn(now);
			const last = shiftDay(today, PLAN_DAYS_AHEAD);
			// Never past the last day that can be planned.
			const to = query.to ? ([query.to, last].sort()[0] as string) : today;
			const from = shiftDay(to, -(query.count - 1));
			// A page within the comparisons' reach loads up to today (they look
			// back from today); an older page loads only itself and its history.
			const recent = to >= shiftDay(today, -LOOKBACK_DAYS);
			const loadTo = recent && to < today ? today : to;
			const [loaded, listed, firstDay, plans] = await Promise.all([
				deps.loadRaw(userId, from, loadTo),
				patternsOrNone(userId),
				deps.firstDay(userId),
				deps.plans(userId, from, to),
			]);
			const raw = {
				...loaded,
				events: await deps.sourced(userId, loaded.events),
			};
			const comparisons = recent ? compareDays(raw, now) : [];
			const currency = mainCurrency(
				raw.transactions.filter((t) => Number(t.amount) > 0),
			);
			const patternDays = new Map(
				listed.patterns.map((p) => [p.id, p.evidence.map((e) => e.date)]),
			);
			const comparisonDays = new Map(
				comparisons.map((c) => [c.id, [...c.busy.dates, ...c.free.dates]]),
			);
			const input = {
				events: raw.events,
				workouts: raw.workouts,
				transactions: raw.transactions,
				patternDays,
				comparisonDays,
			};
			const h = historyFrom(raw);
			const dates: string[] = [];
			for (let d = to; d >= from; d = shiftDay(d, -1)) dates.push(d);
			return {
				days: dates.map((d) => {
					const plan = plans.get(d) ?? null;
					const day = buildDay(d, input, currency);
					if (!plan && d < today) return day;
					const composed = compose({
						date: d,
						today,
						h,
						events: raw.events,
						plan,
						goals: raw.goals,
					});
					return { ...day, plan: summaryOf(composed) };
				}),
				comparisons,
				calendar: raw.events.length > 0,
				firstDay,
				more: firstDay !== null && from > firstDay,
			};
		},

		async sources(userId: string): Promise<SourceGiftsResponse> {
			const now = deps.now();
			const today = todayIn(now);
			const [counts, listed, raw] = await Promise.all([
				deps.counts(userId),
				patternsOrNone(userId),
				deps.loadRaw(userId, today, today),
			]);
			const historyDays = historyOf(raw, now).days.length;
			return {
				sources: sourceGifts({
					counts: counts.map((c) => ({ ...c, historyDays })),
					patterns: listed.patterns,
					comparisons: compareDays(raw, now).length,
					learning: listed.learning,
					title: patternTitle,
				}),
			};
		},
	};
}

export type DaysService = ReturnType<typeof makeDaysService>;

export const daysService = makeDaysService();
