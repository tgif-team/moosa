import type { PauseHistoryItem } from "@moosa/shared";
import { formatMoney, formatTime, localDate, previousDate } from "./display";

// Pure helpers for the saved pauses screen (issue #51). The hook that loads
// them is in `pauses.ts`; these stay free of React and the API client so the
// tests can run them under plain Node.

/** A pause the user answered, so it has a reason and a decision. */
export type AnsweredPause = PauseHistoryItem & {
	reflection: NonNullable<PauseHistoryItem["reflection"]>;
};

export type PauseDay = { date: string; label: string; pauses: AnsweredPause[] };

// The server groups pauses by day in this zone (PAUSE_TIME_ZONE), and the
// rest of the app reads the clock the same way.
const TIME_ZONE = "Europe/Budapest";

const WEEKDAYS = [
	"Sunday",
	"Monday",
	"Tuesday",
	"Wednesday",
	"Thursday",
	"Friday",
	"Saturday",
];

const MONTHS = [
	"January",
	"February",
	"March",
	"April",
	"May",
	"June",
	"July",
	"August",
	"September",
	"October",
	"November",
	"December",
];

/**
 * The pauses that have an answer, newest first. A pause closed without an
 * answer holds no reason, so it is left out.
 */
export function answeredPauses(items: PauseHistoryItem[]): AnsweredPause[] {
	return items
		.filter((p): p is AnsweredPause => p.reflection !== null)
		.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** What the user did, in the words of the MoosPause buttons. Both neutral. */
export function decisionLabel(
	decision: AnsweredPause["reflection"]["decision"],
): string {
	return decision === "left" ? "Left it" : "Went ahead";
}

/**
 * A day header: "Today", "Yesterday", "Thursday 3 December", or with the
 * year when it is not this year's. Built from the date string, so no time
 * zone can shift it.
 */
export function dayLabel(date: string, today: string): string {
	if (date === today) return "Today";
	if (date === previousDate(today)) return "Yesterday";
	const [year, month, day] = date.split("-").map(Number);
	if (date.slice(0, 4) !== today.slice(0, 4))
		return `${day} ${MONTHS[month - 1]} ${year}`;
	const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
	return `${weekday} ${day} ${MONTHS[month - 1]}`;
}

/**
 * When a pause happened, under its day header: "Just now", "12 min ago" in
 * the first hour, the clock time after that.
 */
export function pauseTime(
	createdAt: string,
	now: Date,
	timeZone = TIME_ZONE,
): string {
	const minutes = Math.floor((now.getTime() - Date.parse(createdAt)) / 60_000);
	if (minutes < 1) return "Just now";
	if (minutes < 60) return `${minutes} min ago`;
	return formatTime(createdAt, timeZone);
}

/** The small line under the site: the time, then the basket total if known. */
export function pauseMeta(
	pause: PauseHistoryItem,
	now: Date,
	timeZone = TIME_ZONE,
): string {
	const time = pauseTime(pause.createdAt, now, timeZone);
	return pause.total ? `${time}, ${formatMoney(pause.total)}` : time;
}

/** How many items a pause card lists before "and N more". */
export const PAUSE_ITEMS_SHOWN = 3;

export type PauseItemLine = { key: string; name: string; price: string | null };

/**
 * What the user was about to buy (issue #242): the first few items MoosPause
 * read from the page, each with its price when the page showed one, and how
 * many more there were. Items without a name are skipped.
 */
export function pauseItems(
	pause: PauseHistoryItem,
	max = PAUSE_ITEMS_SHOWN,
): { lines: PauseItemLine[]; more: number } {
	const named = pause.items
		.map((item) => ({ ...item, name: item.name.trim() }))
		.filter((item) => item.name.length > 0);
	return {
		lines: named.slice(0, max).map((item, i) => ({
			key: `${i}:${item.name}`,
			name: item.name,
			price: item.price ? formatMoney(item.price) : null,
		})),
		more: Math.max(0, named.length - max),
	};
}

/** Pauses (already newest first) in one group per day, newest day first. */
export function groupByDay(
	pauses: AnsweredPause[],
	now: Date,
	timeZone = TIME_ZONE,
): PauseDay[] {
	const today = localDate(now, timeZone);
	const days: PauseDay[] = [];
	for (const pause of pauses) {
		const date = localDate(new Date(pause.createdAt), timeZone);
		const last = days.at(-1);
		if (last?.date === date) last.pauses.push(pause);
		else days.push({ date, label: dayLabel(date, today), pauses: [pause] });
	}
	return days;
}

/**
 * The hero's number: "1 pause", "4 pauses". `more` when the server had more
 * than one page, so the count is a floor: "40+ pauses".
 */
export function pauseCount(
	count: number,
	more: boolean,
): { value: string; unit: string } {
	return {
		value: more ? `${count}+` : String(count),
		unit: count === 1 && !more ? "pause" : "pauses",
	};
}
