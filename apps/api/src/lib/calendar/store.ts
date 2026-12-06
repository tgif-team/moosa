import {
	and,
	calendarEvents,
	calendarSourceEvents,
	calendarSources,
	db,
	eq,
	inArray,
	sql,
} from "@moosa/db";
import { CALENDAR_LIMITS, type CalendarSource } from "@moosa/shared";
import {
	diffEventRows,
	type EventRow,
	type ImportedEvent,
	toRows,
} from "./events";
import { CalendarFetchError, type CalendarFetcher } from "./fetch";
import { parseIcs } from "./ics";
import { localDateOf } from "./time";

/**
 * Connected calendars in the database. Event titles are personal: this
 * module stores them for the day context and never logs them, and no code
 * here sends them anywhere. Logs carry only source ids and error codes.
 */

type SourceRow = typeof calendarSources.$inferSelect;
type Stats = { n: number; lo: Date | null; hi: Date | null };

const HOUR_MS = 3_600_000;
const CHUNK = 500;
/** A link that failed is not retried by the background refresh for this long. */
const RETRY_AFTER_MS = 30 * 60_000;

const eventSource = (kind: SourceRow["kind"]) =>
	kind === "device" ? "calendar-device" : "calendar-link";

/** Rows per source, and the first/last instant they cover. */
async function stats(userId: string): Promise<Map<string, Stats>> {
	const rows = await db
		.select({
			sourceId: calendarSourceEvents.sourceId,
			n: sql<number>`count(*)::int`,
			lo: sql<Date | string | null>`min(${calendarEvents.startsAt})`,
			hi: sql<
				Date | string | null
			>`max(greatest(${calendarEvents.startsAt}, ${calendarEvents.endsAt} - interval '1 millisecond'))`,
		})
		.from(calendarSourceEvents)
		.innerJoin(
			calendarEvents,
			eq(calendarEvents.id, calendarSourceEvents.eventId),
		)
		.where(eq(calendarEvents.userId, userId))
		.groupBy(calendarSourceEvents.sourceId);
	const date = (v: Date | string | null) => (v === null ? null : new Date(v));
	return new Map(
		rows.map((r) => [
			r.sourceId,
			{ n: Number(r.n), lo: date(r.lo), hi: date(r.hi) },
		]),
	);
}

function toWire(row: SourceRow, s: Stats | undefined): CalendarSource {
	return {
		id: row.id,
		kind: row.kind,
		label: row.label,
		eventsStored: s?.n ?? 0,
		from: s?.lo ? localDateOf(s.lo.getTime()) : null,
		to: s?.hi ? localDateOf(s.hi.getTime()) : null,
		lastSyncedAt: row.lastSyncedAt.toISOString(),
	};
}

async function sourceRows(userId: string) {
	return db.query.calendarSources.findMany({
		where: (s, { eq }) => eq(s.userId, userId),
		orderBy: (s, { asc }) => [asc(s.createdAt), asc(s.id)],
	});
}

export async function listSources(userId: string): Promise<CalendarSource[]> {
	const [rows, s] = await Promise.all([sourceRows(userId), stats(userId)]);
	// The phone's calendar first, then links in the order they were added.
	return rows
		.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "device" ? -1 : 1))
		.map((r) => toWire(r, s.get(r.id)));
}

export async function getSource(userId: string, id: string) {
	return db.query.calendarSources.findFirst({
		where: (s, { and, eq }) => and(eq(s.id, id), eq(s.userId, userId)),
	});
}

export async function sourceWire(userId: string, id: string) {
	const [row, s] = await Promise.all([getSource(userId, id), stats(userId)]);
	return row ? toWire(row, s.get(row.id)) : null;
}

/**
 * Brings one source's rows in `calendar_events` (and nothing else) in line
 * with `rows`, in a single transaction. Events that did not change keep
 * their rows and ids; only removed ones are deleted and new ones inserted
 * (#276), so sending the same calendar again writes no events. The source
 * row is locked first, so two syncs of the same source cannot interleave
 * and duplicate rows.
 */
export async function replaceSourceEvents(
	userId: string,
	sourceId: string,
	rows: EventRow[],
	patch: Partial<Pick<SourceRow, "etag" | "lastModified" | "label">> = {},
	now = new Date(),
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [src] = await tx
			.select({ id: calendarSources.id, kind: calendarSources.kind })
			.from(calendarSources)
			.where(
				and(
					eq(calendarSources.id, sourceId),
					eq(calendarSources.userId, userId),
				),
			)
			.for("update");
		if (!src) return false;
		const stored = await tx
			.select({
				id: calendarEvents.id,
				kind: calendarEvents.kind,
				title: calendarEvents.title,
				startsAt: calendarEvents.startsAt,
				endsAt: calendarEvents.endsAt,
			})
			.from(calendarSourceEvents)
			.innerJoin(
				calendarEvents,
				eq(calendarEvents.id, calendarSourceEvents.eventId),
			)
			.where(eq(calendarSourceEvents.sourceId, sourceId));
		const { remove, insert } = diffEventRows(stored, rows);
		for (let i = 0; i < remove.length; i += CHUNK)
			await tx
				.delete(calendarEvents)
				.where(inArray(calendarEvents.id, remove.slice(i, i + CHUNK)));
		for (let i = 0; i < insert.length; i += CHUNK) {
			const inserted = await tx
				.insert(calendarEvents)
				.values(
					insert.slice(i, i + CHUNK).map((r) => ({
						...r,
						userId,
						source: eventSource(src.kind),
					})),
				)
				.returning({ id: calendarEvents.id });
			await tx
				.insert(calendarSourceEvents)
				.values(inserted.map((r) => ({ eventId: r.id, sourceId })));
		}
		await tx
			.update(calendarSources)
			.set({
				...patch,
				syncedEvents: rows.length,
				lastSyncedAt: now,
				lastAttemptAt: now,
			})
			.where(eq(calendarSources.id, sourceId));
		return true;
	});
}

/** Deletes a source and exactly the rows it brought in. */
export async function deleteSource(
	userId: string,
	sourceId: string,
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const [src] = await tx
			.select({ id: calendarSources.id })
			.from(calendarSources)
			.where(
				and(
					eq(calendarSources.id, sourceId),
					eq(calendarSources.userId, userId),
				),
			)
			.for("update");
		if (!src) return false;
		await tx
			.delete(calendarEvents)
			.where(
				sql`${calendarEvents.id} in (select ${calendarSourceEvents.eventId} from ${calendarSourceEvents} where ${calendarSourceEvents.sourceId} = ${sourceId})`,
			);
		await tx.delete(calendarSources).where(eq(calendarSources.id, sourceId));
		return true;
	});
}

/** The user's one "device" source, created on first sync. */
export async function deviceSource(userId: string, now = new Date()) {
	await db
		.insert(calendarSources)
		.values({
			userId,
			kind: "device",
			label: "Phone calendar",
			lastSyncedAt: now,
		})
		.onConflictDoNothing();
	const row = await db.query.calendarSources.findFirst({
		where: (s, { and, eq }) => and(eq(s.userId, userId), eq(s.kind, "device")),
	});
	if (!row) throw new Error("device calendar source missing");
	return row;
}

export async function syncDevice(
	userId: string,
	events: ImportedEvent[],
	now = new Date(),
) {
	const src = await deviceSource(userId, now);
	await replaceSourceEvents(userId, src.id, toRows(events), {}, now);
	return (await sourceWire(userId, src.id)) as CalendarSource;
}

/** Normalised link used to spot the same calendar added twice. */
export const sameLink = (a: string, b: string) =>
	a.trim().replace(/^webcals?:\/\//i, "https://") ===
	b.trim().replace(/^webcals?:\/\//i, "https://");

const KNOWN_HOSTS: [RegExp, string][] = [
	[/(^|\.)calendar\.google\.com$/, "Google Calendar"],
	[/(^|\.)outlook\.(live|office365|office)\.com$/, "Outlook"],
	[/(^|\.)icloud\.com$/, "iCloud Calendar"],
	[/moodle/, "Moodle"],
];

/** The calendar's own name if it has one, else a name for its host. */
export function defaultLabel(url: string, calendarName: string | null) {
	if (calendarName) return calendarName.slice(0, 60);
	const host = new URL(url.replace(/^webcals?:\/\//i, "https://")).hostname;
	return KNOWN_HOSTS.find(([re]) => re.test(host))?.[1] ?? host.slice(0, 60);
}

/** Fetches and parses a link; throws CalendarFetchError with a user-readable message. */
export async function readLink(
	fetcher: CalendarFetcher,
	url: string,
	now: Date,
	conditional?: { etag?: string | null; lastModified?: string | null },
) {
	const res = await fetcher(url, conditional);
	if (res.status === "not_modified") return null;
	const parsed = parseIcs(res.body, {
		now,
		daysBack: CALENDAR_LIMITS.daysBack,
		daysAhead: CALENDAR_LIMITS.daysAhead,
		maxEvents: CALENDAR_LIMITS.maxEvents,
		maxTitleLength: CALENDAR_LIMITS.maxTitleLength,
	});
	return { ...parsed, etag: res.etag, lastModified: res.lastModified };
}

export async function linkSources(userId: string) {
	const rows = await sourceRows(userId);
	return rows.filter((r) => r.kind === "link");
}

/** Creates a link source after a successful first fetch and parse. */
export async function addLink(
	userId: string,
	fetcher: CalendarFetcher,
	url: string,
	label: string | undefined,
	now = new Date(),
): Promise<CalendarSource> {
	const parsed = await readLink(fetcher, url, now);
	if (!parsed)
		throw new CalendarFetchError(
			"unreachable",
			"The calendar server gave no calendar.",
		);
	const [row] = await db
		.insert(calendarSources)
		.values({
			userId,
			kind: "link",
			label: label ?? defaultLabel(url, parsed.calendarName),
			url: url.trim().replace(/^webcals?:\/\//i, "https://"),
			etag: parsed.etag,
			lastModified: parsed.lastModified,
			lastSyncedAt: now,
		})
		.returning();
	if (!row) throw new Error("calendar source insert failed");
	try {
		await replaceSourceEvents(userId, row.id, toRows(parsed.events), {}, now);
	} catch (e) {
		await db.delete(calendarSources).where(eq(calendarSources.id, row.id));
		throw e;
	}
	return (await sourceWire(userId, row.id)) as CalendarSource;
}

const inFlight = new Map<string, Promise<void>>();

/**
 * Re-fetches one link source. `force` skips the conditional request (used
 * when rows went missing, e.g. after a demo reset).
 */
export function syncLink(
	userId: string,
	row: SourceRow,
	fetcher: CalendarFetcher,
	now = new Date(),
	force = false,
): Promise<void> {
	const running = inFlight.get(row.id);
	if (running) return running;
	const run = (async () => {
		if (!row.url) return;
		await db
			.update(calendarSources)
			.set({ lastAttemptAt: now })
			.where(eq(calendarSources.id, row.id));
		const parsed = await readLink(
			fetcher,
			row.url,
			now,
			force ? undefined : { etag: row.etag, lastModified: row.lastModified },
		);
		if (!parsed) {
			await db
				.update(calendarSources)
				.set({ lastSyncedAt: now })
				.where(eq(calendarSources.id, row.id));
			return;
		}
		await replaceSourceEvents(
			userId,
			row.id,
			toRows(parsed.events),
			{
				etag: parsed.etag,
				lastModified: parsed.lastModified,
			},
			now,
		);
	})().finally(() => inFlight.delete(row.id));
	inFlight.set(row.id, run);
	return run;
}

/** Whether a link source should be fetched again before a review. */
export function isStale(row: SourceRow, stored: number, now: Date): boolean {
	if (row.kind !== "link" || !row.url) return false;
	if (
		row.lastAttemptAt &&
		now.getTime() - row.lastAttemptAt.getTime() < RETRY_AFTER_MS &&
		row.lastAttemptAt > row.lastSyncedAt
	)
		return false;
	const old =
		now.getTime() - row.lastSyncedAt.getTime() >
		CALENDAR_LIMITS.staleAfterHours * HOUR_MS;
	return old || stored < row.syncedEvents;
}

const log = (sourceId: string, e: unknown) =>
	console.warn(
		`calendar refresh failed for source ${sourceId}: ${e instanceof CalendarFetchError ? e.code : "error"}`,
	);

/**
 * Refreshes the user's stale link sources, waiting at most `budgetMs`.
 * Never throws: a slow or broken calendar must not hold up or fail the
 * daily review. A refresh still running after the budget finishes in the
 * background and counts from the next review on.
 */
export async function refreshStaleCalendars(
	userId: string,
	opts: { fetcher: CalendarFetcher; budgetMs?: number; now?: Date },
): Promise<void> {
	try {
		const now = opts.now ?? new Date();
		const [rows, s] = await Promise.all([sourceRows(userId), stats(userId)]);
		const stale = rows.filter((r) => isStale(r, s.get(r.id)?.n ?? 0, now));
		if (!stale.length) return;
		const work = Promise.allSettled(
			stale.map((r) =>
				syncLink(
					userId,
					r,
					opts.fetcher,
					now,
					(s.get(r.id)?.n ?? 0) < r.syncedEvents,
				).catch((e) => log(r.id, e)),
			),
		);
		let timer: NodeJS.Timeout | undefined;
		await Promise.race([
			work,
			new Promise((resolve) => {
				timer = setTimeout(resolve, opts.budgetMs ?? 3000);
			}),
		]);
		clearTimeout(timer);
	} catch (e) {
		console.warn(
			`calendar refresh skipped: ${e instanceof Error ? e.name : "error"}`,
		);
	}
}
