/** Wall-clock time helpers for calendar import; pure, Intl only. */

export const CALENDAR_TIME_ZONE = "Europe/Budapest";

export type Wall = {
	y: number;
	m: number; // 1-12
	d: number;
	h: number;
	mi: number;
	s: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
	let f = formatters.get(timeZone);
	if (!f) {
		f = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hourCycle: "h23",
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
			second: "2-digit",
		});
		formatters.set(timeZone, f);
	}
	return f;
}

/** Whether Intl knows `timeZone` (an IANA name such as "Europe/Budapest"). */
export function isTimeZone(timeZone: string): boolean {
	try {
		formatter(timeZone);
		return true;
	} catch {
		return false;
	}
}

/** The wall clock in `timeZone` at instant `ms`. */
export function wallAt(ms: number, timeZone: string): Wall {
	const parts: Record<string, number> = {};
	for (const p of formatter(timeZone).formatToParts(new Date(ms))) {
		if (p.type !== "literal") parts[p.type] = Number(p.value);
	}
	return {
		y: parts.year as number,
		m: parts.month as number,
		d: parts.day as number,
		h: parts.hour as number,
		mi: parts.minute as number,
		s: parts.second as number,
	};
}

const wallMs = (w: Wall) => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);

/**
 * The instant at which the wall clock in `timeZone` shows `w`. A time that
 * does not exist (skipped by a DST jump) lands just after the jump; an
 * ambiguous one (repeated hour) takes the first, summer-time reading.
 */
export function wallToMs(w: Wall, timeZone: string): number {
	if (timeZone === "UTC") return wallMs(w);
	const guess = wallMs(w);
	const offset = (ms: number) => wallMs(wallAt(ms, timeZone)) - ms;
	const o1 = offset(guess - 12 * 3_600_000);
	const o2 = offset(guess + 12 * 3_600_000);
	const t1 = guess - o1;
	if (o1 === o2) return t1;
	const t2 = guess - o2;
	const ok1 = wallMs(wallAt(t1, timeZone)) === guess;
	const ok2 = wallMs(wallAt(t2, timeZone)) === guess;
	if (ok1 && ok2) return Math.min(t1, t2);
	if (ok1) return t1;
	if (ok2) return t2;
	// In the gap: keep the clock time, read with the earlier (pre-jump) offset.
	return guess - Math.min(o1, o2);
}

/** "YYYY-MM-DD" of a wall date. */
export const dateKey = (w: Pick<Wall, "y" | "m" | "d">) =>
	`${w.y}-${String(w.m).padStart(2, "0")}-${String(w.d).padStart(2, "0")}`;

/** Calendar arithmetic on the date part only. */
export function addDaysWall(w: Wall, days: number): Wall {
	const t = new Date(Date.UTC(w.y, w.m - 1, w.d + days));
	return {
		...w,
		y: t.getUTCFullYear(),
		m: t.getUTCMonth() + 1,
		d: t.getUTCDate(),
	};
}

/** 0 = Monday … 6 = Sunday. */
export const weekdayOf = (w: Pick<Wall, "y" | "m" | "d">) =>
	(new Date(Date.UTC(w.y, w.m - 1, w.d)).getUTCDay() + 6) % 7;

export const daysInMonth = (y: number, m: number) =>
	new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Local midnight (start of `date`) in Europe/Budapest. */
export const localMidnight = (w: Pick<Wall, "y" | "m" | "d">) =>
	wallToMs({ y: w.y, m: w.m, d: w.d, h: 0, mi: 0, s: 0 }, CALENDAR_TIME_ZONE);

/** The Europe/Budapest local day of an instant, "YYYY-MM-DD". */
export const localDateOf = (ms: number) =>
	dateKey(wallAt(ms, CALENDAR_TIME_ZONE));
