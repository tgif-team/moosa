import {
	CALENDAR_LIMITS,
	cutChars,
	type DeviceCalendarEvent,
} from "@moosa/shared";
import { normalise } from "../score/util";
import {
	addDaysWall,
	CALENDAR_TIME_ZONE,
	localMidnight,
	wallAt,
	wallToMs,
} from "./time";

/**
 * Turns imported events (from the phone or a calendar link) into
 * `calendar_events` rows the context builder already understands:
 *
 * - "deadline": a title that reads like a deadline or an exam (Moodle's
 *   "… is due", "Beadandó határidő", "ZH", "Vizsga"). Placed at the event's
 *   start; an all-day one at 23:59 local on its first day, like the seed.
 *   A timed one longer than 30 minutes (an exam sitting) also keeps a
 *   "class" row, because those hours are booked.
 * - "all_day": other all-day events (a birthday, a trip). Ignored by hours
 *   booked and last event end, still read by planned-exception detection.
 * - "class": every other timed event, i.e. booked hours.
 *
 * Only titles and times from the source are used; nothing is inferred.
 */

export type ImportedEvent = {
	title: string;
	start: Date;
	end: Date;
	allDay: boolean;
};

export type EventRow = {
	kind: "class" | "deadline" | "all_day";
	title: string;
	startsAt: Date;
	endsAt: Date;
};

const DAY_MS = 86_400_000;
const EXAM_BLOCK_MS = 30 * 60_000;

/** Normalised (accent-free) title words; "*" = any word starting with it. */
export const DEADLINE_KEYWORDS = [
	"deadline*",
	"due",
	"hatarido*",
	"beadas*",
	"beadando*",
	"assignment*",
	"submission*",
	"exam",
	"exams",
	"zh",
	"vizsga*",
	"zarthelyi*",
];

export function isDeadlineTitle(title: string): boolean {
	const words = normalise(title).split(" ").filter(Boolean);
	return words.some((w) =>
		DEADLINE_KEYWORDS.some((k) =>
			k.endsWith("*") ? w.startsWith(k.slice(0, -1)) : w === k,
		),
	);
}

export function toRows(events: ImportedEvent[]): EventRow[] {
	const rows: EventRow[] = [];
	for (const e of events) {
		const base = { title: e.title, startsAt: e.start, endsAt: e.end };
		if (isDeadlineTitle(e.title)) {
			const at = e.allDay
				? wallToMs(
						{
							...wallAt(e.start.getTime(), CALENDAR_TIME_ZONE),
							h: 23,
							mi: 59,
							s: 0,
						},
						CALENDAR_TIME_ZONE,
					)
				: e.start.getTime();
			rows.push({
				...base,
				kind: "deadline",
				startsAt: new Date(at),
				endsAt: new Date(at),
			});
			if (!e.allDay && e.end.getTime() - e.start.getTime() > EXAM_BLOCK_MS)
				rows.push({ ...base, kind: "class" });
		} else rows.push({ ...base, kind: e.allDay ? "all_day" : "class" });
	}
	return rows;
}

export type StoredEventRow = EventRow & { id: string };

/**
 * Half an emoji (a lone surrogate), left in rows stored before #279 cut on
 * whole characters, or sent by a phone. Node's UTF-8 encoding turns it into
 * U+FFFD on the way to the database, so the stored title has U+FFFD there.
 */
const LONE_SURROGATE =
	/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * An event row as the database will hold it. Typed by EventRow's fields, so
 * a field added to EventRow must be added here too, or the type-check fails.
 */
const rowKey = (r: EventRow) => {
	const k: Record<keyof EventRow, string | number> = {
		kind: r.kind,
		startsAt: r.startsAt.getTime(),
		endsAt: r.endsAt.getTime(),
		title: r.title.replace(LONE_SURROGATE, "�"),
	};
	// The title last, so a "|" in it cannot blur the other fields.
	return `${k.kind}|${k.startsAt}|${k.endsAt}|${k.title}`;
};

/**
 * What a sync must change (#276): a stored row whose kind, title and times
 * all match an incoming row stays, with its id, so answers keyed by event id
 * (the AI's exception kinds) still point at it. Only rows that went away are
 * removed and only new ones inserted. Identical events are matched one to
 * one, so a calendar holding the same event twice keeps two rows.
 */
export function diffEventRows(
	stored: StoredEventRow[],
	incoming: EventRow[],
): { remove: string[]; insert: EventRow[] } {
	const unmatched = new Map<string, string[]>();
	for (const s of stored) {
		const ids = unmatched.get(rowKey(s));
		if (ids) ids.push(s.id);
		else unmatched.set(rowKey(s), [s.id]);
	}
	const insert: EventRow[] = [];
	for (const r of incoming)
		if (!unmatched.get(rowKey(r))?.shift()) insert.push(r);
	return { remove: [...unmatched.values()].flat(), insert };
}

/** [now − 120 days, now + 60 days]. */
export function syncWindow(now: Date) {
	return {
		lo: now.getTime() - CALENDAR_LIMITS.daysBack * DAY_MS,
		hi: now.getTime() + CALENDAR_LIMITS.daysAhead * DAY_MS,
	};
}

/**
 * The local day an all-day instant stands for. Phones send all-day events
 * as local midnight (in UTC: 23:00 the day before) or as UTC midnight;
 * shifting by 12 h reads both as the intended Budapest day.
 */
const allDayDate = (ms: number, shift: number) =>
	wallAt(ms + shift, CALENDAR_TIME_ZONE);

/**
 * Device sync: drops events that end before they start or fall outside the
 * window; snaps all-day events to local midnights; cuts long titles.
 */
export function fromDevice(
	events: DeviceCalendarEvent[],
	now: Date,
): ImportedEvent[] {
	const { lo, hi } = syncWindow(now);
	const out: ImportedEvent[] = [];
	for (const e of events) {
		let start = Date.parse(e.start);
		let end = Date.parse(e.end);
		if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
			continue;
		if (e.allDay) {
			const first = allDayDate(start, 12 * 3_600_000);
			let last = allDayDate(end, -12 * 3_600_000);
			start = localMidnight(first);
			if (localMidnight(last) < start) last = first;
			end = localMidnight(addDaysWall(last, 1));
		}
		if (end < lo || start > hi) continue;
		out.push({
			title: cutChars(e.title, CALENDAR_LIMITS.maxTitleLength).trim(),
			start: new Date(start),
			end: new Date(end),
			allDay: e.allDay,
		});
	}
	return out;
}
