import type { ExceptionDay } from "../score/index";
import { addDays, localParts, normalise } from "../score/util";

/**
 * Planned exception days (docs/SCORE.md: a trip, a birthday, a planned
 * night out raise that day's expected spend), spotted from calendar event
 * titles.
 *
 * A keyword pass always runs first. With the user's `aiUsesCalendar` switch
 * on, the AI decides the titles it misses (`exception-ai.ts`), and
 * `exceptionDaysWith` reads those stored kinds; with it off, keywords only.
 *
 * The label is the kind ("birthday", "trip"), never the raw title: the
 * label ends up in the score reasons, which the insight LLM reads.
 */

export type CalendarEventLike = {
	/** The calendar_events id, when loaded from the database. */
	id?: string;
	title: string;
	startsAt: Date;
	endsAt: Date;
};

export type ExceptionDayDetector = (
	events: CalendarEventLike[],
	timeZone: string,
) => ExceptionDay[];

/**
 * Kind → title words (normalised, accents stripped). A word ending in "*"
 * matches any title word starting with it (Hungarian suffixes: "szulinapi",
 * "utazasra"); others must match a whole word ("party" but not "partial").
 */
export const EXCEPTION_KEYWORDS: Record<string, string[]> = {
	birthday: ["birthday*", "bday", "szulinap*", "szuletesnap*", "nevnap*"],
	party: ["party", "parties", "buli*", "hazibuli*", "farsang*"],
	trip: [
		"trip",
		"trips",
		"travel*",
		"flight*",
		"vacation*",
		"holiday*",
		"utazas*",
		"nyaralas*",
		"kirandulas*",
		"repulo*",
		"szabadsag*",
	],
	concert: ["concert*", "festival*", "gig", "gigs", "koncert*", "fesztival*"],
	wedding: ["wedding*", "eskuvo*", "lagzi*"],
	celebration: ["anniversary", "graduation", "evfordulo*", "diplomaosztas*"],
};

const wordMatches = (word: string, key: string) =>
	key.endsWith("*") ? word.startsWith(key.slice(0, -1)) : word === key;

/** Longest stretch of days a single event can mark (a long trip). */
const MAX_EVENT_DAYS = 14;

export function exceptionKind(title: string): string | null {
	const words = normalise(title).split(" ").filter(Boolean);
	for (const [kind, stems] of Object.entries(EXCEPTION_KEYWORDS)) {
		if (words.some((w) => stems.some((k) => wordMatches(w, k)))) return kind;
	}
	return null;
}

/**
 * Keywords first, then the AI's stored kind for the event (eventId → kind,
 * or null for an ordinary day).
 */
export function exceptionDaysWith(
	aiKinds: Map<string, string | null>,
): ExceptionDayDetector {
	return (events, timeZone) =>
		exceptionDaysBy(
			events,
			timeZone,
			(e) =>
				exceptionKind(e.title) ?? (e.id ? (aiKinds.get(e.id) ?? null) : null),
		);
}

/** One exception per local day (the first matching event wins), sorted by date. */
export const detectExceptionDays: ExceptionDayDetector = (events, timeZone) =>
	exceptionDaysBy(events, timeZone, (e) => exceptionKind(e.title));

function exceptionDaysBy(
	events: CalendarEventLike[],
	timeZone: string,
	kindOf: (e: CalendarEventLike) => string | null,
): ExceptionDay[] {
	const byDate = new Map<string, ExceptionDay>();
	const sorted = [...events].sort(
		(a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
	);
	for (const e of sorted) {
		const kind = kindOf(e);
		if (!kind) continue;
		const first = localParts(e.startsAt.toISOString(), timeZone).date;
		// An event ending exactly at midnight does not take the next day.
		const lastInstant = new Date(
			Math.max(e.startsAt.getTime(), e.endsAt.getTime() - 1),
		);
		const last = localParts(lastInstant.toISOString(), timeZone).date;
		let d = first;
		for (let i = 0; i < MAX_EVENT_DAYS && d <= last; i++, d = addDays(d, 1)) {
			if (!byDate.has(d)) byDate.set(d, { date: d, label: kind });
		}
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
