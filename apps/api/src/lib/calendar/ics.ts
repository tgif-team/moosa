import { cutChars } from "@moosa/shared";
import {
	addDaysWall,
	CALENDAR_TIME_ZONE,
	daysInMonth,
	isTimeZone,
	localMidnight,
	type Wall,
	wallToMs,
	weekdayOf,
} from "./time";

/**
 * A small iCalendar (RFC 5545) reader for calendar links: Google Calendar's
 * private address, Outlook, Apple, Moodle exports. Pure: text in, events in
 * the window out. Only titles and times are read.
 *
 * Supported: line unfolding, VEVENT (VALARM and VTIMEZONE skipped),
 * SUMMARY (unescaped), DTSTART/DTEND as DATE (all-day), UTC ("Z"), TZID
 * (IANA names, Windows names for Central/Western Europe and UTC, and
 * prefixed ids such as "/mozilla.org/…/Europe/Budapest") and floating
 * (read as Europe/Budapest); DURATION when DTEND is missing;
 * STATUS:CANCELLED skipped; RRULE with FREQ=DAILY/WEEKLY/MONTHLY/YEARLY,
 * INTERVAL, COUNT, UNTIL, BYDAY (incl. "2MO"/"-1FR" for MONTHLY) and
 * BYMONTHDAY (MONTHLY); EXDATE; RECURRENCE-ID overrides of single
 * occurrences.
 *
 * Not supported (first occurrence only, counted in `unsupportedRules`):
 * other FREQs, BYSETPOS, BYWEEKNO, BYYEARDAY, BYHOUR…, BYMONTH outside
 * YEARLY. Not read: RDATE, RANGE=THISANDFUTURE, the VTIMEZONE rules
 * themselves (Intl's zone data is used instead).
 */

export type IcsEvent = {
	title: string;
	start: Date;
	end: Date;
	allDay: boolean;
};

export type IcsResult = {
	calendarName: string | null;
	events: IcsEvent[];
	/** More than `maxEvents` fell in the window; the ones nearest `now` were kept. */
	truncated: boolean;
	unsupportedRules: number;
};

export type IcsOptions = {
	now: Date;
	daysBack: number;
	daysAhead: number;
	maxEvents: number;
	maxTitleLength: number;
};

const DAY_MS = 86_400_000;
/** Occurrences generated per recurring event, in or out of the window. */
const MAX_ITERATIONS = 20_000;

type Prop = { name: string; params: Record<string, string>; value: string };

/** Unfolds lines (CRLF or LF followed by a space or tab continues a line). */
export function unfold(text: string): string[] {
	return text
		.replace(/^﻿/, "")
		.replace(/\r\n?/g, "\n")
		.replace(/\n[ \t]/g, "")
		.split("\n");
}

function parseLine(line: string): Prop | null {
	let i = 0;
	let quoted = false;
	for (; i < line.length; i++) {
		const ch = line[i];
		if (ch === '"') quoted = !quoted;
		else if (ch === ":" && !quoted) break;
	}
	if (i >= line.length) return null;
	const head = line.slice(0, i);
	const value = line.slice(i + 1);
	const [rawName, ...rawParams] = head.split(";");
	const params: Record<string, string> = {};
	for (const p of rawParams) {
		const eq = p.indexOf("=");
		if (eq < 0) continue;
		params[p.slice(0, eq).toUpperCase()] = p
			.slice(eq + 1)
			.replace(/^"|"$/g, "");
	}
	return { name: (rawName ?? "").toUpperCase(), params, value };
}

/** TEXT value unescaping; a line break in a title becomes a space. */
export function unescapeText(v: string): string {
	return v
		.replace(/\\([\\;,nN])/g, (_, c: string) =>
			c === "n" || c === "N" ? " " : c,
		)
		.replace(/\s+/g, " ")
		.trim();
}

const WINDOWS_ZONES: Record<string, string> = {
	"central europe standard time": "Europe/Budapest",
	"central european standard time": "Europe/Warsaw",
	"w. europe standard time": "Europe/Berlin",
	"romance standard time": "Europe/Paris",
	"gmt standard time": "Europe/London",
	"greenwich standard time": "Atlantic/Reykjavik",
	"e. europe standard time": "Europe/Chisinau",
	"fle standard time": "Europe/Kiev",
	utc: "UTC",
	"coordinated universal time": "UTC",
};

/** An Intl-usable zone for a TZID, or Europe/Budapest when unknown. */
export function resolveZone(tzid: string | undefined): string {
	if (!tzid) return CALENDAR_TIME_ZONE;
	const id = tzid.trim();
	if (isTimeZone(id)) return id;
	const win = WINDOWS_ZONES[id.toLowerCase()];
	if (win) return win;
	const tail = id.match(/([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/)?.[1];
	if (tail && isTimeZone(tail)) return tail;
	return CALENDAR_TIME_ZONE;
}

type DateValue =
	| { kind: "date"; wall: Wall }
	| { kind: "time"; wall: Wall; zone: string };

/** DATE ("20261205") or DATE-TIME ("20261205T100000", "…Z") with its zone. */
function parseDateValue(
	value: string,
	params: Record<string, string>,
): DateValue | null {
	const m = value
		.trim()
		.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
	if (!m) return null;
	const wall: Wall = {
		y: Number(m[1]),
		m: Number(m[2]),
		d: Number(m[3]),
		h: Number(m[4] ?? 0),
		mi: Number(m[5] ?? 0),
		s: Number(m[6] ?? 0),
	};
	if (wall.m < 1 || wall.m > 12 || wall.d < 1 || wall.d > 31) return null;
	if (m[4] === undefined || params.VALUE === "DATE")
		return { kind: "date", wall: { ...wall, h: 0, mi: 0, s: 0 } };
	return { kind: "time", wall, zone: m[7] ? "UTC" : resolveZone(params.TZID) };
}

const instant = (v: DateValue) =>
	v.kind === "date" ? localMidnight(v.wall) : wallToMs(v.wall, v.zone);

/** "P1D", "PT1H30M", "P2W", "-PT15M" → { days, ms }. */
export function parseDuration(v: string): { days: number; ms: number } | null {
	const m = v
		.trim()
		.match(
			/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/,
		);
	if (!m || v.trim().replace(/^[+-]/, "") === "P") return null;
	const sign = m[1] === "-" ? -1 : 1;
	const days = sign * (Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0));
	const ms =
		sign *
		(Number(m[4] ?? 0) * 3_600_000 +
			Number(m[5] ?? 0) * 60_000 +
			Number(m[6] ?? 0) * 1000);
	return { days, ms };
}

type RawEvent = {
	uid: string | null;
	summary: string;
	start: DateValue | null;
	end: DateValue | null;
	duration: { days: number; ms: number } | null;
	cancelled: boolean;
	rrule: string | null;
	exdates: DateValue[];
	recurrenceId: DateValue | null;
};

function readEvents(lines: string[]): {
	name: string | null;
	events: RawEvent[];
} {
	const events: RawEvent[] = [];
	let name: string | null = null;
	let current: RawEvent | null = null;
	let nested = 0; // VALARM etc. inside a VEVENT
	for (const line of lines) {
		if (!line) continue;
		const prop = parseLine(line);
		if (!prop) continue;
		const upper = prop.value.trim().toUpperCase();
		if (prop.name === "BEGIN") {
			if (upper === "VEVENT" && !current) {
				current = {
					uid: null,
					summary: "",
					start: null,
					end: null,
					duration: null,
					cancelled: false,
					rrule: null,
					exdates: [],
					recurrenceId: null,
				};
				nested = 0;
			} else if (current) nested++;
			continue;
		}
		if (prop.name === "END") {
			if (current && nested > 0) nested--;
			else if (current && upper === "VEVENT") {
				events.push(current);
				current = null;
			}
			continue;
		}
		if (!current) {
			if (prop.name === "X-WR-CALNAME" && !name)
				name = unescapeText(prop.value) || null;
			continue;
		}
		if (nested > 0) continue;
		switch (prop.name) {
			case "UID":
				current.uid = prop.value.trim();
				break;
			case "SUMMARY":
				current.summary = unescapeText(prop.value);
				break;
			case "DTSTART":
				current.start = parseDateValue(prop.value, prop.params);
				break;
			case "DTEND":
				current.end = parseDateValue(prop.value, prop.params);
				break;
			case "DURATION":
				current.duration = parseDuration(prop.value);
				break;
			case "STATUS":
				current.cancelled = upper === "CANCELLED";
				break;
			case "RRULE":
				current.rrule = prop.value.trim();
				break;
			case "EXDATE":
				for (const v of prop.value.split(",")) {
					const d = parseDateValue(v, prop.params);
					if (d) current.exdates.push(d);
				}
				break;
			case "RECURRENCE-ID":
				current.recurrenceId = parseDateValue(prop.value, prop.params);
				break;
		}
	}
	return { name, events };
}

type Rule = {
	freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
	interval: number;
	count: number | null;
	until: DateValue | null;
	byDay: { n: number; wd: number }[];
	byMonthDay: number[];
};

const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];

/** null: not a rule this reader can expand. */
export function parseRule(text: string): Rule | null {
	const parts: Record<string, string> = {};
	for (const kv of text.split(";")) {
		const eq = kv.indexOf("=");
		if (eq > 0) parts[kv.slice(0, eq).toUpperCase()] = kv.slice(eq + 1);
	}
	const freq = parts.FREQ?.toUpperCase();
	if (
		freq !== "DAILY" &&
		freq !== "WEEKLY" &&
		freq !== "MONTHLY" &&
		freq !== "YEARLY"
	)
		return null;
	const known = new Set([
		"FREQ",
		"INTERVAL",
		"COUNT",
		"UNTIL",
		"BYDAY",
		"BYMONTHDAY",
		"BYMONTH",
		"WKST",
	]);
	if (Object.keys(parts).some((k) => !known.has(k))) return null;
	if (parts.BYMONTHDAY && freq !== "MONTHLY") return null;
	if (parts.BYMONTH && freq !== "YEARLY") return null;
	if (freq === "YEARLY" && (parts.BYDAY || parts.BYMONTH)) return null;
	const byDay: { n: number; wd: number }[] = [];
	for (const raw of (parts.BYDAY ?? "").split(",").filter(Boolean)) {
		const m = raw
			.toUpperCase()
			.match(/^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/);
		if (!m) return null;
		const n = m[1] ? Number(m[1]) : 0;
		if (n !== 0 && freq !== "MONTHLY") return null;
		byDay.push({ n, wd: WEEKDAYS.indexOf(m[2] as string) });
	}
	const byMonthDay: number[] = [];
	for (const raw of (parts.BYMONTHDAY ?? "").split(",").filter(Boolean)) {
		const n = Number(raw);
		if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 31) return null;
		byMonthDay.push(n);
	}
	const interval = Math.max(1, Number(parts.INTERVAL ?? 1) || 1);
	const count = parts.COUNT ? Math.max(0, Number(parts.COUNT) || 0) : null;
	const until = parts.UNTIL ? parseDateValue(parts.UNTIL, {}) : null;
	return { freq, interval, count, until, byDay, byMonthDay };
}

/** Candidate dates of one period (day, week, month, year), in order. */
function periodDates(rule: Rule, start: Wall, period: number): Wall[] {
	switch (rule.freq) {
		case "DAILY": {
			const d = addDaysWall(start, period * rule.interval);
			return rule.byDay.length && !rule.byDay.some((b) => b.wd === weekdayOf(d))
				? []
				: [d];
		}
		case "WEEKLY": {
			const monday = addDaysWall(
				start,
				-weekdayOf(start) + period * rule.interval * 7,
			);
			const days = rule.byDay.length
				? [...new Set(rule.byDay.map((b) => b.wd))].sort((a, b) => a - b)
				: [weekdayOf(start)];
			return days.map((wd) => addDaysWall(monday, wd));
		}
		case "MONTHLY": {
			const idx = start.m - 1 + period * rule.interval;
			const y = start.y + Math.floor(idx / 12);
			const m = (idx % 12) + 1;
			const dim = daysInMonth(y, m);
			const days = new Set<number>();
			if (rule.byMonthDay.length) {
				for (const n of rule.byMonthDay) {
					const d = n > 0 ? n : dim + n + 1;
					if (d >= 1 && d <= dim) days.add(d);
				}
			} else if (rule.byDay.length) {
				const firstWd = weekdayOf({ y, m, d: 1 });
				for (const { n, wd } of rule.byDay) {
					const first = 1 + ((wd - firstWd + 7) % 7);
					const all: number[] = [];
					for (let d = first; d <= dim; d += 7) all.push(d);
					if (n === 0) for (const d of all) days.add(d);
					else {
						const d = n > 0 ? all[n - 1] : all[all.length + n];
						if (d) days.add(d);
					}
				}
			} else if (start.d <= dim) days.add(start.d);
			return [...days]
				.sort((a, b) => a - b)
				.map((d) => ({ ...start, y, m, d }));
		}
		case "YEARLY": {
			const y = start.y + period * rule.interval;
			return start.d <= daysInMonth(y, start.m) ? [{ ...start, y }] : [];
		}
	}
}

const wallKey = (w: Wall) =>
	w.y * 10_000 + w.m * 100 + w.d + (w.h * 3600 + w.mi * 60 + w.s) / 1e5;

/**
 * Occurrence starts (as wall times in the event's own zone) of a recurring
 * event, from DTSTART on, until COUNT/UNTIL or `endMs`.
 */
function expand(
	rule: Rule,
	start: DateValue,
	endMs: number,
	toMs: (w: Wall) => number,
): Wall[] {
	const out: Wall[] = [];
	const first = wallKey(start.wall);
	const untilMs = rule.until ? instant(rule.until) : null;
	const untilDate =
		rule.until?.kind === "date" ? wallKey({ ...rule.until.wall }) : null;
	let produced = 0;
	for (let period = 0, guard = 0; guard < MAX_ITERATIONS; period++) {
		const dates = periodDates(rule, start.wall, period);
		let past = false;
		for (const d of dates) {
			const w = { ...d, h: start.wall.h, mi: start.wall.mi, s: start.wall.s };
			if (wallKey(w) < first) continue;
			guard++;
			const ms = toMs(w);
			if (
				untilDate !== null
					? wallKey({ ...w, h: 0, mi: 0, s: 0 }) > untilDate
					: untilMs !== null && ms > untilMs
			) {
				past = true;
				break;
			}
			if (ms > endMs) {
				past = true;
				break;
			}
			out.push(w);
			produced++;
			if (rule.count !== null && produced >= rule.count) {
				past = true;
				break;
			}
		}
		if (past) break;
		// A period with no dates (Feb 30th, a filtered day) still moves on.
		if (period > MAX_ITERATIONS) break;
	}
	return out;
}

/**
 * Parses an iCalendar text into events overlapping
 * [now − daysBack, now + daysAhead]. Times are absolute instants; all-day
 * events run from local (Europe/Budapest) midnight to midnight.
 */
export function parseIcs(text: string, opts: IcsOptions): IcsResult {
	const { name, events: raw } = readEvents(unfold(text));
	const lo = opts.now.getTime() - opts.daysBack * DAY_MS;
	const hi = opts.now.getTime() + opts.daysAhead * DAY_MS;
	const out: IcsEvent[] = [];
	let unsupportedRules = 0;

	// RECURRENCE-ID: an edited (or cancelled) single occurrence replaces the
	// master's occurrence at that original start.
	const overridden = new Map<string, Set<number>>();
	for (const e of raw) {
		if (!e.uid || !e.recurrenceId) continue;
		const set = overridden.get(e.uid) ?? new Set<number>();
		set.add(instant(e.recurrenceId));
		overridden.set(e.uid, set);
	}

	const title = (s: string) => cutChars(s, opts.maxTitleLength);
	const push = (t: string, start: number, end: number, allDay: boolean) => {
		if (end < start) return;
		// Zero-length events (a Moodle due date) still belong to their instant.
		if (end < lo || start > hi || (end === lo && start < lo)) return;
		out.push({
			title: title(t),
			start: new Date(start),
			end: new Date(end),
			allDay,
		});
	};

	for (const e of raw) {
		if (e.cancelled || !e.start) continue;
		const start = e.start;
		const allDay = start.kind === "date";
		const zone = start.kind === "time" ? start.zone : CALENDAR_TIME_ZONE;
		const toMs = (w: Wall) => (allDay ? localMidnight(w) : wallToMs(w, zone));
		// Length of one occurrence: whole days for all-day events, else ms.
		let spanDays = 0;
		let spanMs = 0;
		if (e.end) {
			if (allDay && e.end.kind === "date") {
				spanDays = Math.round(
					(Date.UTC(e.end.wall.y, e.end.wall.m - 1, e.end.wall.d) -
						Date.UTC(start.wall.y, start.wall.m - 1, start.wall.d)) /
						DAY_MS,
				);
			} else spanMs = instant(e.end) - toMs(start.wall);
		} else if (e.duration) {
			spanDays = e.duration.days;
			spanMs = e.duration.ms;
		} else if (allDay) spanDays = 1;
		const endOf = (w: Wall) =>
			spanDays !== 0
				? (allDay
						? localMidnight(addDaysWall(w, spanDays))
						: wallToMs(addDaysWall(w, spanDays), zone)) + spanMs
				: toMs(w) + spanMs;

		const rule = e.rrule && !e.recurrenceId ? parseRule(e.rrule) : null;
		if (e.rrule && !e.recurrenceId && !rule) unsupportedRules++;
		if (!rule) {
			push(e.summary, toMs(start.wall), endOf(start.wall), allDay);
			continue;
		}
		const skip = new Set<number>(overridden.get(e.uid ?? "") ?? []);
		const skipDates = new Set<string>();
		for (const x of e.exdates) {
			skip.add(instant(x));
			if (x.kind === "date")
				skipDates.add(`${x.wall.y}-${x.wall.m}-${x.wall.d}`);
		}
		for (const w of expand(rule, start, hi, toMs)) {
			const s = toMs(w);
			if (skip.has(s) || skipDates.has(`${w.y}-${w.m}-${w.d}`)) continue;
			push(e.summary, s, endOf(w), allDay);
		}
	}

	out.sort((a, b) => a.start.getTime() - b.start.getTime());
	if (out.length <= opts.maxEvents)
		return {
			calendarName: name,
			events: out,
			truncated: false,
			unsupportedRules,
		};
	const now = opts.now.getTime();
	const kept = [...out]
		.sort(
			(a, b) =>
				Math.abs(a.start.getTime() - now) - Math.abs(b.start.getTime() - now),
		)
		.slice(0, opts.maxEvents)
		.sort((a, b) => a.start.getTime() - b.start.getTime());
	return {
		calendarName: name,
		events: kept,
		truncated: true,
		unsupportedRules,
	};
}
