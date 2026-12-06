// Pure helpers for the calendar step: reading the phone's calendar into the
// device-sync body, and checking a pasted calendar link.
//
// The calendar API is being built on another branch (issue #40). These types
// copy its agreed contract: replace them with @moosa/shared once #40 lands.

import { CALENDAR_LIMITS, cutChars } from "@moosa/shared";

/** Replace with @moosa/shared once #40 lands. */
export type DeviceEventInput = {
	title: string;
	/** ISO datetime. */
	start: string;
	end: string;
	allDay: boolean;
};

/** Replace with @moosa/shared once #40 lands. */
export type CalendarSource = {
	id: string;
	kind: "device" | "link";
	label: string;
	eventsStored: number;
	from: string | null;
	to: string | null;
};

export const PAST_DAYS = 90;
export const FUTURE_DAYS = 30;
/** What one device sync may carry; the server refuses more (#275). */
export const MAX_EVENTS = CALENDAR_LIMITS.maxEvents;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The window read from the phone: the last 90 days and the next 30. */
export function syncWindow(now = new Date()): { from: Date; to: Date } {
	return {
		from: new Date(now.getTime() - PAST_DAYS * DAY_MS),
		to: new Date(now.getTime() + FUTURE_DAYS * DAY_MS),
	};
}

/** What expo-calendar gives for an event, as far as Moosa reads it. */
export type PhoneEvent = {
	title?: string | null;
	startDate?: string | Date | null;
	endDate?: string | Date | null;
	allDay?: boolean | null;
};

const iso = (v: string | Date | null | undefined): string | null => {
	if (v == null) return null;
	const d = v instanceof Date ? v : new Date(v);
	return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * Only title, start, end and all-day leave the phone. Events without valid
 * times are dropped; an untitled event is sent as "Busy"; oldest first.
 */
export function toDeviceEvents(
	events: readonly PhoneEvent[],
): DeviceEventInput[] {
	const out: DeviceEventInput[] = [];
	for (const e of events) {
		const start = iso(e.startDate);
		const end = iso(e.endDate);
		if (!start || !end || end < start) continue;
		out.push({
			title:
				cutChars(e.title?.trim() ?? "", CALENDAR_LIMITS.maxTitleLength) ||
				"Busy",
			start,
			end,
			allDay: Boolean(e.allDay),
		});
	}
	out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
	return out.slice(-MAX_EVENTS);
}

/**
 * A pasted calendar link, cleaned up: webcal:// becomes https://. Returns an
 * error message when it can't be a calendar link.
 */
export function checkCalendarLink(
	input: string,
): { url: string } | { error: string } {
	const text = input.trim();
	if (!text) return { error: "Paste your calendar's link first." };
	const url = text.replace(/^webcals?:\/\//i, "https://");
	let parsed: URL;
	try {
		parsed = new URL(url);
	} catch {
		return { error: "That doesn't look like a link. It starts with https://" };
	}
	if (parsed.protocol !== "https:")
		return { error: "Moosa only reads secure links (https://)." };
	return { url: parsed.toString() };
}

/** "Work calendar, 128 events". */
export function sourceLine(source: CalendarSource): string {
	const n = source.eventsStored;
	return `${source.label}, ${n === 1 ? "1 event" : `${n} events`}`;
}

/** The connected message: with events "Connected: Phone calendar, 23 events". */
export function connectedLine(source: CalendarSource): string {
	if (source.eventsStored === 0)
		return `Connected. No events in the last ${PAST_DAYS} days yet.`;
	return `Connected: ${sourceLine(source)}`;
}

/** "What you do" chips: the ticket's normal week plus common activities. */
export const ACTIVITY_CHIPS = [
	"Studying",
	"Working",
	"Training regularly",
	"Going out at weekends",
	"Irregular schedule",
	"Football",
	"Gaming",
	"Travel",
] as const;
