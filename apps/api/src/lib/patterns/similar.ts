/**
 * "Days like this one": the one definition of which past days are similar,
 * shared by Moosa's nudges (#57) and the Patterns detector (#67). Pure.
 *
 * Similar days are the days in the 42 days before the given local day with the
 * same weekday and the same day type (long or not) that are on record: a class
 * or deadline, or a purchase. Nothing at or after `at` is looked at.
 *
 * The two count differently on purpose: a nudge (`similarDays`) counts only
 * purchases within WINDOW_MIN of the time now, the Patterns screen counts the
 * whole day. The days are the same; `matched` can differ.
 */

export const TIME_ZONE = "Europe/Budapest";
export const LOOKBACK_DAYS = 42;
export const LONG_DAY_HOURS = 5;
export const WINDOW_MIN = 90;
export const MIN_MATCHED = 3;
export const MIN_SHARE = 0.6;

export type SimilarPurchase = {
	category: string | null;
	occurredAt: Date;
	/** Only the date is real; the time must not be used. */
	dateOnly?: boolean;
};

export type SimilarEvent = {
	kind: "class" | "deadline" | "all_day";
	startsAt: Date;
	endsAt: Date;
};

export type Similar = {
	matched: number;
	of: number;
	outcome: string | null;
	label: string | null;
	longDay: boolean;
};

const HOUR = 3_600_000;
const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const timeFormat = new Intl.DateTimeFormat("en-GB", {
	timeZone: TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

export const localDay = (d: Date) => dayFormat.format(d);

export function localMinutes(d: Date): number {
	const [h = 0, m = 0] = timeFormat.format(d).split(":").map(Number);
	return h * 60 + m;
}

/** `date` is a local "YYYY-MM-DD"; calendar arithmetic, so DST-safe. */
export function shiftDay(date: string, by: number): string {
	const d = new Date(`${date}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() + by);
	return d.toISOString().slice(0, 10);
}

/** 0 = Sunday. */
export const weekdayOf = (date: string) =>
	new Date(`${date}T12:00:00Z`).getUTCDay();

const PLURALS = [
	"Sundays",
	"Mondays",
	"Tuesdays",
	"Wednesdays",
	"Thursdays",
	"Fridays",
	"Saturdays",
];

export const weekdayPlural = (weekday: number) => PLURALS[weekday] as string;

/** Local days whose class hours add up to a long day. */
export function longDays(events: SimilarEvent[]): Set<string> {
	const hours = new Map<string, number>();
	for (const e of events) {
		if (e.kind !== "class") continue;
		const day = localDay(e.startsAt);
		hours.set(
			day,
			(hours.get(day) ?? 0) +
				(e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
		);
	}
	return new Set(
		[...hours].filter(([, h]) => h >= LONG_DAY_HOURS).map(([day]) => day),
	);
}

/** Days with a class or deadline, or a purchase. The rest say nothing. */
export function daysOnRecord(
	transactions: { occurredAt: Date }[],
	events: SimilarEvent[],
): Set<string> {
	return new Set([
		...events
			.filter((e) => e.kind !== "all_day")
			.map((e) => localDay(e.startsAt)),
		...transactions.map((t) => localDay(t.occurredAt)),
	]);
}

/**
 * The similar days before `today`, newest first. `transactions` must only hold
 * purchases made before the moment asked about.
 */
export function similarDates(input: {
	transactions: { occurredAt: Date }[];
	events: SimilarEvent[];
	today: string;
	/** 0 = Sunday. */
	weekday: number;
	longDay: boolean;
}): string[] {
	const long = longDays(input.events);
	const known = daysOnRecord(input.transactions, input.events);
	const days: string[] = [];
	for (let back = 1; back <= LOOKBACK_DAYS; back++) {
		const date = shiftDay(input.today, -back);
		if (
			weekdayOf(date) === input.weekday &&
			known.has(date) &&
			long.has(date) === input.longDay
		)
			days.push(date);
	}
	return days;
}

export function similarDays(input: {
	transactions: SimilarPurchase[];
	events: SimilarEvent[];
	at: Date;
}): Similar {
	const { at } = input;
	const today = localDay(at);
	const longDay = longDays(input.events).has(today);
	const past = input.transactions.filter((t) => t.occurredAt < at);
	const days = similarDates({
		transactions: past,
		events: input.events,
		today,
		weekday: weekdayOf(today),
		longDay,
	});

	const now = localMinutes(at);
	const wanted = new Set(days);
	const near = past.filter(
		(t) =>
			!t.dateOnly &&
			!!t.category &&
			wanted.has(localDay(t.occurredAt)) &&
			Math.abs(localMinutes(t.occurredAt) - now) <= WINDOW_MIN,
	);
	const counts = new Map<string, number>();
	for (const t of near) {
		const category = t.category as string;
		counts.set(category, (counts.get(category) ?? 0) + 1);
	}
	const outcome =
		[...counts].sort(
			(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
		)[0]?.[0] ?? null;
	const matched = new Set(
		near
			.filter((t) => t.category === outcome)
			.map((t) => localDay(t.occurredAt)),
	).size;
	return {
		matched,
		of: days.length,
		outcome,
		label:
			outcome === null
				? null
				: `${matched} of your last ${days.length} ${longDay ? "long " : ""}${weekdayPlural(weekdayOf(today))}`,
		longDay,
	};
}

export const enoughEvidence = (matched: number, of: number) =>
	matched >= MIN_MATCHED && of > 0 && matched / of >= MIN_SHARE;
