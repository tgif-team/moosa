import type {
	ContextSnapshot,
	ContributorKey,
	CreateGoal,
	GoalCheckIn,
	Money,
	PauseHistoryItem,
	ScoreTier,
	Transaction,
} from "@moosa/shared";

export type Tier = "good" | "okay" | "low";

const NBSP = " ";

export function scoreTier(score: number): Tier {
	if (score >= 67) return "good";
	if (score >= 40) return "okay";
	return "low";
}

const TIER_LABELS: Record<Tier, string> = {
	good: "on track",
	okay: "mindful",
	low: "heavier day",
};

export function tierLabel(tier: Tier): string {
	return TIER_LABELS[tier];
}

function clamp(n: number, min: number, max: number): number {
	if (Number.isNaN(n)) return min;
	return Math.min(max, Math.max(min, n));
}

export function scoreFraction(score: number): number {
	return clamp(score / 100, 0, 1);
}

export function learningFraction(day: number, total = 7): number {
	return clamp(day / total, 0, 1);
}

function groupThousands(digits: string): string {
	return digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

export function splitMoney(money: Money): { value: string; unit: string } {
	const n = Number(money.amount);
	if (money.currency === "HUF") {
		return { value: groupThousands(String(Math.round(n))), unit: "Ft" };
	}
	const [int, dec] = n.toFixed(2).split(".");
	return { value: `${groupThousands(int)}.${dec}`, unit: money.currency };
}

export function formatMoney(money: Money): string {
	const { value, unit } = splitMoney(money);
	return `${value}${NBSP}${unit}`;
}

export type GoalText = { kind: string; title: string };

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

/** "2027-03-01" to "1 March 2027". Built by hand so no time zone can shift it. */
export function formatDate(iso: string): string {
	const [year, month, day] = iso.split("-").map(Number);
	return `${day} ${MONTHS[(month ?? 1) - 1]} ${year}`;
}

function capitalise(text: string): string {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A goal as one short label and one plain sentence, for cards and lists. */
export function describeGoal(goal: CreateGoal): GoalText {
	switch (goal.type) {
		case "limit":
			return {
				kind: "Limit",
				title: `Up to ${formatMoney(goal.cap)} a ${goal.period} on ${goal.subject}`,
			};
		case "swap":
			return {
				kind: "Swap",
				title: capitalise(
					`${goal.prefer} instead of ${goal.avoid}, ${goal.situation}`,
				),
			};
		case "save_toward":
			return {
				kind: "Saving",
				title: `${formatMoney(goal.target)} by ${formatDate(goal.by)}`,
			};
	}
}

// ---- Today screen (docs/SCORE.md) ----

// The server reviews days in this zone, so the app reads the clock the same
// way wherever the phone is.
const REVIEW_TIME_ZONE = "Europe/Budapest";

const TIER_TONES: Record<ScoreTier["key"], Tier> = {
	green: "good",
	yellow: "okay",
	red: "low",
};

/** The API's tier key as the design tier that picks a gradient. */
export function tierTone(key: ScoreTier["key"]): Tier {
	return TIER_TONES[key];
}

/**
 * The insight arrives as one string: "<what shaped the day> Try tomorrow:
 * <tip>", sometimes ending in "Today's room for <goal>: <amount>." The room
 * has its own place on the screen, so it is dropped here.
 */
export function splitInsight(text: string): {
	summary: string;
	tip: string | null;
} {
	const body = text.replace(/\s*Today's room for .*$/is, "");
	const match = /\btry tomorrow:\s*/i.exec(body);
	if (!match) return { summary: body.trim(), tip: null };
	return {
		summary: body.slice(0, match.index).trim(),
		tip: body.slice(match.index + match[0].length).trim() || null,
	};
}

function zonedParts(date: Date, timeZone: string): Record<string, string> {
	const parts = new Intl.DateTimeFormat("en-GB", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).formatToParts(date);
	return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** Today's date ("2026-12-06") where the server reviews days. */
export function localDate(now: Date, timeZone = REVIEW_TIME_ZONE): string {
	const p = zonedParts(now, timeZone);
	return `${p.year}-${p.month}-${p.day}`;
}

/** An ISO timestamp as "23:40" where the server reviews days. */
export function formatTime(iso: string, timeZone = REVIEW_TIME_ZONE): string {
	const p = zonedParts(new Date(iso), timeZone);
	return `${p.hour}:${p.minute}`;
}

/** Short facts about the moment of a purchase. Only what the snapshot holds. */
export function contextChips(context: ContextSnapshot): string[] {
	const chips: string[] = [];
	if (context.workoutToday) chips.push("gym day");
	if (context.hoursBooked >= 4)
		chips.push(`${Math.round(context.hoursBooked)}h of classes`);
	if (context.deadlineWithin48h) chips.push("deadline soon");
	if (context.timeOfDay === "night") chips.push("late night");
	const sinceFood = context.hoursSinceLastFoodPurchase;
	if (sinceFood !== null && sinceFood >= 5)
		chips.push(`${Math.round(sinceFood)}h since food`);
	return chips;
}

const CONTRIBUTOR_LABELS: Record<ContributorKey, string> = {
	goals: "Goals",
	spending_rhythm: "Spending rhythm",
	conscious_choices: "Conscious choices",
	day_fit: "Day fit",
};

export function contributorLabel(key: ContributorKey): string {
	return CONTRIBUTOR_LABELS[key];
}

/** Adds up the amounts in the first currency; null for an empty list. */
export function sumMoney(items: Money[]): Money | null {
	const currency = items[0]?.currency;
	if (currency === undefined) return null;
	const total = items
		.filter((m) => m.currency === currency)
		.reduce((sum, m) => sum + Number(m.amount), 0);
	// Two decimals at most, without float noise or a trailing ".00".
	return { amount: String(Math.round(total * 100) / 100), currency };
}

export type CheckInSummary = {
	title: string;
	status: string;
	/** 0..1 for a bar; null when there is nothing to measure yet. */
	progress: number | null;
	lines: string[];
};

const PERIOD_WORDS = { day: "today", week: "this week", month: "this month" };

const PERIOD_LIMITS = {
	day: "today's",
	week: "this week's",
	month: "this month's",
};

function times(n: number): string {
	return n === 1 ? "once" : `${n} times`;
}

function days(n: number): string {
	return n === 1 ? "1 day" : `${n} days`;
}

/** A goal check-in as a title, a calm status and one fact per line. */
export function checkInSummary(c: GoalCheckIn): CheckInSummary {
	const title = capitalise(c.label);
	switch (c.type) {
		case "limit": {
			const status = {
				over_cap: `Past ${PERIOD_LIMITS[c.period]} limit`,
				over_pace: "Ahead of an even pace",
				on_pace: "On an even pace",
				under_pace: "Under an even pace",
			}[c.status];
			const lines = [
				`${formatMoney(c.spentSoFar)} of ${formatMoney(c.cap)} ${PERIOD_WORDS[c.period]}`,
			];
			if (c.yesterdayShareOfCap > 0)
				lines.push(
					`This day used ${Math.round(c.yesterdayShareOfCap * 100)}% of the limit`,
				);
			lines.push(
				`Room today: ${formatMoney(c.todayRoom)}, with ${days(c.daysLeft)} left`,
			);
			return {
				title,
				status,
				progress: clamp(
					Number(c.spentSoFar.amount) / Number(c.cap.amount),
					0,
					1,
				),
				lines,
			};
		}
		case "swap": {
			const total = c.preferCount + c.avoidCount;
			return {
				title,
				status: {
					on_track: "On track",
					slipping: "Drifting",
					no_data: "Nothing to go on yet",
				}[c.status],
				progress: total > 0 ? c.preferCount / total : null,
				lines:
					total > 0
						? [
								capitalise(
									`${c.prefer} ${times(c.preferCount)}, ${c.avoid} ${times(c.avoidCount)}`,
								),
							]
						: [],
			};
		}
		case "save_toward":
			return {
				title,
				status: "Not tracked yet",
				progress: null,
				lines: [
					`${formatMoney(c.target)} by ${formatDate(c.by)}`,
					`About ${formatMoney(c.perDayNeeded)} a day for the ${days(c.daysLeft)} left`,
				],
			};
	}
}

// ---- Transaction detail ----

/** An ISO timestamp as "5 December 2026, 23:40" where the server reviews days. */
export function formatDateTime(
	iso: string,
	timeZone = REVIEW_TIME_ZONE,
): string {
	return `${formatDate(localDate(new Date(iso), timeZone))}, ${formatTime(iso, timeZone)}`;
}

/**
 * When a purchase happened. Bank and statement rows have only a date (their
 * `occurredAt` is a noon placeholder), so those show the day alone.
 */
export function purchaseWhen(
	occurredAt: string,
	context: ContextSnapshot,
	timeZone = REVIEW_TIME_ZONE,
): string {
	return context.timeOfDay === null
		? formatDate(localDate(new Date(occurredAt), timeZone))
		: formatDateTime(occurredAt, timeZone);
}

/** "fast_food" as "Fast food". */
export function categoryLabel(category: string | null): string {
	if (!category) return "No category yet";
	return capitalise(category.replace(/_/g, " "));
}

const SOURCE_LABELS: Record<Transaction["source"], string | null> = {
	seed: null,
	injected: null,
	notification: "Bank notification",
	manual: "Added by hand",
	import: "Imported statement",
	bank: "Your bank",
};

/** Where a purchase came from, in plain words; null for demo data. */
export function sourceLabel(source: Transaction["source"]): string | null {
	return SOURCE_LABELS[source];
}

const WEEKDAYS: Record<ContextSnapshot["weekday"], string> = {
	mon: "Monday",
	tue: "Tuesday",
	wed: "Wednesday",
	thu: "Thursday",
	fri: "Friday",
	sat: "Saturday",
	sun: "Sunday",
};

const PLACES: Record<ContextSnapshot["locationType"], string | null> = {
	campus: "on campus",
	home: "at home",
	gym: "at the gym",
	other: null,
};

/**
 * One line every purchase has: "Saturday evening, at home". A purchase whose
 * source gave only a date has no time of day, and none is made up.
 */
export function momentLine(context: ContextSnapshot): string {
	const weekday = WEEKDAYS[context.weekday];
	const when = context.timeOfDay ? `${weekday} ${context.timeOfDay}` : weekday;
	const place = PLACES[context.locationType];
	return place ? `${when}, ${place}` : when;
}

/**
 * The context chips for the detail screen, plus the day's last class. The
 * snapshot holds the last class of the whole day, so it can still be ahead of
 * the purchase. "late night" is left out: the moment line already says night.
 */
export function momentChips(
	context: ContextSnapshot,
	occurredAt: string,
): string[] {
	const chips = contextChips(context).filter((chip) => chip !== "late night");
	// Without a purchase time there is no telling which side of it classes ended.
	if (context.lastEventEnd && context.timeOfDay !== null) {
		const over = Date.parse(context.lastEventEnd) <= Date.parse(occurredAt);
		chips.push(
			`classes ${over ? "ended" : "until"} ${formatTime(context.lastEventEnd)}`,
		);
	}
	return chips;
}

/** The calendar day before "2026-12-05". */
export function previousDate(date: string): string {
	const day = new Date(`${date}T00:00:00Z`);
	day.setUTCDate(day.getUTCDate() - 1);
	return day.toISOString().slice(0, 10);
}

// The server links a pause to a purchase when the totals are this close
// (REFLECTION_AMOUNT_TOLERANCE in apps/api/src/lib/score/constants.ts).
const PAUSE_AMOUNT_TOLERANCE = 0.15;

// Same spelling rule as the server's categoryKey: accents off, lower case,
// anything that is not a letter or digit becomes one underscore.
function categoryKey(category: string): string {
	return category
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, " ")
		.trim()
		.replace(/ /g, "_");
}

/**
 * The MoosPause moment that led to a purchase, if there was one. The API has
 * no direct link, so this follows the score engine's rule: the user went
 * ahead, on the same day, in the same category, for about the same amount.
 */
export function matchPause(
	transaction: Transaction,
	pauses: PauseHistoryItem[],
): PauseHistoryItem | null {
	if (!transaction.category) return null;
	const day = localDate(new Date(transaction.occurredAt));
	const category = categoryKey(transaction.category);
	const amount = Number(transaction.money.amount);
	// In the order they were answered, as the server does, so the earliest
	// answer wins a tie.
	const sorted = [...pauses].sort((a, b) =>
		(a.reflection?.createdAt ?? "").localeCompare(
			b.reflection?.createdAt ?? "",
		),
	);
	for (const pause of sorted) {
		if (pause.reflection?.decision !== "continued" || !pause.total) continue;
		if (localDate(new Date(pause.reflection.createdAt)) !== day) continue;
		if (categoryKey(pause.category) !== category) continue;
		const total = Number(pause.total.amount);
		if (Math.abs(amount - total) <= total * PAUSE_AMOUNT_TOLERANCE)
			return pause;
	}
	return null;
}

// ---- Demo controls ----

/**
 * Bank notifications the demo menu can send, written the way OTP sends them
 * so the API's parser reads them. The merchants are ones it already knows, so
 * the category needs no AI call and the purchase lands within a second or two.
 * `merchant`, `note` and `money` are only for the row: the API reads `text`.
 */
export const SAMPLE_NOTIFICATIONS: {
	merchant: string;
	note: string;
	money: Money;
	text: string;
}[] = [
	{
		merchant: "Wolt",
		note: "delivery",
		money: { amount: "4890", currency: "HUF" },
		text: "-4 890 Ft értékben sikeresen vásároltál a(z) WOLT.COM webshopjában.",
	},
	{
		merchant: "Costa Coffee",
		note: "coffee",
		money: { amount: "1490", currency: "HUF" },
		text: "-1 490 Ft értékben sikeresen vásároltál a COSTA COFFEE kereskedőnél.",
	},
	{
		merchant: "Lidl",
		note: "groceries",
		money: { amount: "6240", currency: "HUF" },
		text: "-6 240 Ft értékben sikeresen vásároltál a LIDL kereskedőnél.",
	},
];

/**
 * What to say once an injected notification became a purchase. `sent` is how
 * many went out since the menu opened, so a repeat of the same sample still
 * reads as news.
 */
export function injectedLine(transaction: Transaction, sent = 1): string {
	const merchant = transaction.merchantName ?? transaction.merchantRaw;
	const line = `${merchant}, ${formatMoney(transaction.money)} is on Today now.`;
	return sent > 1 ? `${line} ${sent} sent so far.` : line;
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What to say once the account is back to the seeded persona. */
export function resetLine(seeded: {
	transactions: number;
	calendarEvents: number;
	workouts: number;
}): string {
	return `Back to the seeded state: ${count(seeded.transactions, "purchase")}, ${count(seeded.calendarEvents, "calendar event")} and ${count(seeded.workouts, "workout")}.`;
}
