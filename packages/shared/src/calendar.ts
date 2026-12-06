import { z } from "zod";
import { dateSchema, idSchema } from "./common";

/**
 * Calendar connection (#40): the phone's calendar ("device", pushed by the
 * app) or a calendar link (".ics", fetched by the server). Imported events
 * feed the day context (hours booked, last event end, deadlines) and the
 * planned-exception days of the daily review.
 */

export const CALENDAR_LIMITS = {
	/** Events per device sync, and expanded events per link. */
	maxEvents: 2000,
	/** Longer titles are cut, not rejected. */
	maxTitleLength: 200,
	daysBack: 120,
	daysAhead: 60,
	maxLinkSources: 5,
	maxLinkBytes: 2 * 1024 * 1024,
	/** A link source older than this is re-fetched when the daily review loads. */
	staleAfterHours: 6,
} as const;

export function cutChars(s: string, max: number): string {
	return Array.from(s.slice(0, 2 * max))
		.slice(0, max)
		.join("");
}

const isoDateTime = z.iso.datetime({ offset: true });

export const calendarSourceKindSchema = z.enum(["device", "link"]);
export type CalendarSourceKind = z.infer<typeof calendarSourceKindSchema>;

export const calendarSourceSchema = z.object({
	id: idSchema,
	kind: calendarSourceKindSchema,
	label: z.string(),
	/** Rows this source currently has in the day context. */
	eventsStored: z.number().int().min(0),
	/** First and last local day (Europe/Budapest) covered by stored events. */
	from: dateSchema.nullable(),
	to: dateSchema.nullable(),
	lastSyncedAt: isoDateTime,
});
export type CalendarSource = z.infer<typeof calendarSourceSchema>;

export const deviceCalendarEventSchema = z.object({
	title: z
		.string()
		.transform((s) => cutChars(s, CALENDAR_LIMITS.maxTitleLength)),
	start: isoDateTime,
	end: isoDateTime,
	allDay: z.boolean(),
});
export type DeviceCalendarEvent = z.infer<typeof deviceCalendarEventSchema>;

/** POST /api/calendar/device-sync: replaces the device source's events. */
export const deviceSyncSchema = z.object({
	events: z.array(deviceCalendarEventSchema).max(CALENDAR_LIMITS.maxEvents),
});
export type DeviceSync = z.infer<typeof deviceSyncSchema>;

/** POST /api/calendar/sources: `webcal://` links are accepted too. */
export const addCalendarSourceSchema = z.object({
	url: z.string().trim().min(1).max(2048),
	label: z.string().trim().min(1).max(60).optional(),
});
export type AddCalendarSource = z.infer<typeof addCalendarSourceSchema>;

export const calendarSourceResponseSchema = z.object({
	source: calendarSourceSchema,
});
export const calendarSourcesResponseSchema = z.object({
	sources: z.array(calendarSourceSchema),
});

export const calendarErrorCodeSchema = z.enum([
	"bad_request",
	"not_https",
	"blocked_host",
	"unreachable",
	"not_calendar",
	"too_large",
	"too_many_sources",
]);
export type CalendarErrorCode = z.infer<typeof calendarErrorCodeSchema>;

/** Every 400 from /api/calendar; `error` is safe to show to the user. */
export const calendarErrorSchema = z.object({
	code: calendarErrorCodeSchema,
	error: z.string(),
});
export type CalendarError = z.infer<typeof calendarErrorSchema>;
