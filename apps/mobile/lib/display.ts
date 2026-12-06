import {
	type ContextSnapshot,
	type ContributorKey,
	type CreateGoal,
	categoryWords,
	type GoalCheckIn,
	type Money,
	type PauseHistoryItem,
	readableKeys,
	SCORE_TIERS,
	type ScoreTier,
	categoryLabel as sharedCategoryLabel,
	type Transaction,
} from "@moosa/shared";

export type Tier = "good" | "okay" | "low";

const NBSP = " ";

export function scoreTier(score: number): Tier {
	if (score >= 67) return "good";
	if (score >= 40) return "okay";
	return "low";
}

// The API's own tier words (SCORE_TIERS, green to red), so the app never
// names a tier differently from the review it shows.
const TIER_LABELS: Record<Tier, ScoreTier["label"]> = {
	good: SCORE_TIERS[0].label,
	okay: SCORE_TIERS[1].label,
	low: SCORE_TIERS[2].label,
};

export function tierLabel(tier: Tier): ScoreTier["label"] {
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

const DAY_MS = 86_400_000;

/** "payday in 3 days" for the next payday, or null once it has passed. */
export function paydayWords(
	iso: string | null,
	now = Date.now(),
): string | null {
	if (!iso) return null;
	const days = Math.ceil((Date.parse(iso) - now) / DAY_MS);
	if (days < 0) return null;
	if (days === 0) return "payday today";
	if (days === 1) return "payday tomorrow";
	return `payday in ${days} days`;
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

/** Sentence case, with any category key in words: "fast_food" is "fast food". */
export function capitalise(text: string): string {
	const words = readableKeys(text);
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A goal as one short label and one plain sentence, for cards and lists. */
export function describeGoal(goal: CreateGoal): GoalText {
	switch (goal.type) {
		case "limit":
			// The catch-all "other" adds nothing: "Up to 50 000 Ft a month".
			return {
				kind: "Limit",
				title:
					goal.subject === "other"
						? `Up to ${formatMoney(goal.cap)} a ${goal.period}`
						: `Up to ${formatMoney(goal.cap)} a ${goal.period} on ${categoryWords(goal.subject)}`,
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
				title: goal.every
					? `${formatMoney(goal.target)} every ${goal.every}${goal.until ? `, until ${formatDate(goal.until)}` : ""}`
					: `${formatMoney(goal.target)} by ${formatDate(goal.by)}`,
			};
	}
}

// ---- Today screen (docs/SCORE.md) ----

// The server reviews days in this zone, so the app reads the clock the same
// way wherever the phone is.
export const REVIEW_TIME_ZONE = "Europe/Budapest";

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
/**
 * Server text writes amounts with plain spaces ("8 480 Ft"); on screen the
 * line never breaks inside one, so those spaces become non-breaking.
 */
export function keepAmountsTogether(text: string): string {
	return text
		.replace(/(\d) (?=\d{3}(?!\d))/g, `$1${NBSP}`)
		.replace(/(\d) (?=Ft\b)/g, `$1${NBSP}`);
}

export function splitInsight(text: string): {
	summary: string;
	tip: string | null;
} {
	const body = keepAmountsTogether(text).replace(
		/\s*Today's room for .*$/is,
		"",
	);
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

/** A typical day's contributor value: the line a pull is measured from. */
export const TYPICAL_CONTRIBUTOR = 60;

/** The contributor that moved the day most, and which way ("down" or "up"). */
export type BiggestPull = { key: ContributorKey; direction: "down" | "up" };

/**
 * Which contributor moved the day most (#106, #107): the one furthest below a
 * typical day (60), weighted by the share of the score it really counted for.
 * When none is below 60, the one furthest above carried it. One left out
 * (no value, or no weight) never wins. A tie goes to the first in the list,
 * so the answer stays put with the rows' fixed order. Null when every counted
 * one sits exactly on 60, or none was counted.
 */
export function biggestPull(
	contributors: readonly {
		key: ContributorKey;
		value: number | null;
		weight: number;
	}[],
): BiggestPull | null {
	let down: { key: ContributorKey; pull: number } | null = null;
	let up: { key: ContributorKey; pull: number } | null = null;
	for (const c of contributors) {
		if (c.value === null || !(c.weight > 0)) continue;
		const pull = (c.value - TYPICAL_CONTRIBUTOR) * c.weight;
		if (pull < 0 && (down === null || pull < down.pull))
			down = { key: c.key, pull };
		if (pull > 0 && (up === null || pull > up.pull)) up = { key: c.key, pull };
	}
	if (down) return { key: down.key, direction: "down" };
	if (up) return { key: up.key, direction: "up" };
	return null;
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

export type CheckInFigure = { label: string; value: string; unit: string };

/**
 * A goal check-in as parts to draw, so each fact is a labelled figure or a
 * piece of the bar and no card reads as a paragraph.
 */
export type CheckInCard = {
	kind: GoalCheckIn["type"];
	title: string;
	/** A word for a chip. `tone` is the gradient; null is the plain grey chip. */
	status: { label: string; tone: Tier | null };
	/** The card's one big number, with what it is measured against. */
	headline: { value: string; unit: string; note: string } | null;
	/**
	 * `value` is how full the bar is (0..1). Up to `lead` it is earlier days,
	 * in ink. With `rest` the part after `value` is the other side of a choice,
	 * drawn in ink too, so the bar is always full.
	 */
	bar: { lead: number; value: number; rest: boolean } | null;
	figures: CheckInFigure[];
};

const PERIOD_WORDS = { day: "today", week: "this week", month: "this month" };

/**
 * The one source for this label. Screens read it as `dayCardCopy.roomToday`
 * in today-copy.ts; it lives here because that file imports this one.
 */
export const ROOM_TODAY = "Room today";

const LIMIT_STATUS: Record<
	Extract<GoalCheckIn, { type: "limit" }>["status"],
	CheckInCard["status"]
> = {
	over_cap: { label: "Over the limit", tone: "low" },
	over_pace: { label: "Going fast", tone: "okay" },
	on_pace: { label: "On pace", tone: "good" },
	under_pace: { label: "Room to spare", tone: "good" },
};

const SWAP_STATUS: Record<
	Extract<GoalCheckIn, { type: "swap" }>["status"],
	CheckInCard["status"]
> = {
	on_track: { label: "On track", tone: "good" },
	slipping: { label: "Mixed", tone: "okay" },
	no_data: { label: "No data yet", tone: null },
};

const share = (n: number) => Math.round(clamp(n, 0, 1) * 1000) / 1000;

function moneyFigure(label: string, money: Money): CheckInFigure {
	return { label, ...splitMoney(money) };
}

/**
 * A goal check-in for its card. `dayLabel` names the day being reviewed
 * ("Today", "Yesterday" or an older weekday), for the figure that shows that
 * day's part.
 */
export function checkInCard(c: GoalCheckIn, dayLabel: string): CheckInCard {
	const title = capitalise(c.label);
	const reviewDay = dayLabel === "Today" || dayLabel === "Yesterday";
	switch (c.type) {
		case "limit": {
			const spent = Number(c.spentSoFar.amount);
			const day = Number(c.yesterday.amount);
			// Past the limit the bar is full and the day keeps its share of it.
			const scale = Math.max(Number(c.cap.amount), spent);
			return {
				kind: "limit",
				title,
				status: LIMIT_STATUS[c.status],
				headline: {
					...splitMoney(c.spentSoFar),
					note: `of ${formatMoney(c.cap)} ${PERIOD_WORDS[c.period]}`,
				},
				bar:
					scale > 0
						? {
								lead: share((spent - day) / scale),
								value: share(spent / scale),
								rest: false,
							}
						: null,
				figures: [
					// The room and days left are for the day after the reviewed one,
					// so an older day leaves them out.
					...(reviewDay
						? [
								moneyFigure(ROOM_TODAY, c.todayRoom),
								{ label: "Days left", value: String(c.daysLeft), unit: "" },
							]
						: []),
					// "Spent today", "Spent yesterday", but "Spent Wednesday".
					moneyFigure(
						`Spent ${reviewDay ? dayLabel.toLowerCase() : dayLabel}`,
						c.yesterday,
					),
				],
			};
		}
		case "swap": {
			const total = c.preferCount + c.avoidCount;
			return {
				kind: "swap",
				title,
				status: SWAP_STATUS[c.status],
				// A swap leads with how often the better choice won.
				headline:
					total > 0
						? {
								value: String(c.preferCount),
								unit: `of ${total}`,
								note: capitalise(`${c.prefer} over ${c.avoid}`),
							}
						: null,
				bar:
					total > 0
						? { lead: 0, value: share(c.preferCount / total), rest: true }
						: null,
				figures:
					total > 0
						? [
								{
									label: capitalise(c.prefer),
									value: String(c.preferCount),
									unit: "",
								},
								{
									label: capitalise(c.avoid),
									value: String(c.avoidCount),
									unit: "",
								},
							]
						: [],
			};
		}
		case "save_toward": {
			const by = c.every
				? `this ${c.every}, by ${formatDate(c.by)}`
				: `by ${formatDate(c.by)}`;
			return {
				kind: "save_toward",
				title,
				status: c.saved
					? c.status === "on_track"
						? { label: "On track", tone: "good" }
						: { label: "Behind", tone: "okay" }
					: { label: "Saving", tone: null },
				headline: c.saved
					? {
							...splitMoney(c.saved),
							note: `of ${formatMoney(c.target)}${c.every ? `, this ${c.every}` : `, by ${formatDate(c.by)}`}`,
						}
					: { ...splitMoney(c.target), note: by },
				bar: c.saved
					? {
							lead: 0,
							value: share(Number(c.saved.amount) / Number(c.target.amount)),
							rest: false,
						}
					: null,
				figures: [
					moneyFigure("A day to get there", c.perDayNeeded),
					{ label: "Days left", value: String(c.daysLeft), unit: "" },
					...(c.until
						? [{ label: "Until", value: formatDate(c.until), unit: "" }]
						: []),
				],
			};
		}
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

/** "fast_food" as "Fast food", "delivery" as "Food delivery". */
export function categoryLabel(category: string | null): string {
	if (!category) return "No category yet";
	return sharedCategoryLabel(category);
}

/** A goal's subject as a tag on a purchase: "fast_food" is "fast food". */
export const subjectWords = (subject: string): string => categoryWords(subject);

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

// ---- Tilt ----

/** One accelerometer reading, in g. */
export type Gravity = { x: number; y: number; z: number };

/** Where the glow should sit (-1..1 each way) and the posture counted as rest. */
export type TiltState = { x: number; y: number; restX: number; restY: number };

/** About 20 degrees away from rest moves the glow all the way. */
const TILT_REACH = 0.35;
/** Each reading closes a tenth of the gap: a jolt or a footstep barely shows. */
const TILT_SMOOTH = 0.1;
/** Rest follows the hand slowly: a new posture is neutral in about ten seconds. */
const TILT_REST = 0.004;
/** Tilt smaller than this is a hand's tremor, and moves nothing. */
const TILT_QUIET = 0.05;

/** Nothing inside the quiet zone, then a smooth ramp to the full reach. */
function tiltTarget(delta: number): number {
	const t = clamp(delta / TILT_REACH, -1, 1);
	const past = Math.abs(t) - TILT_QUIET;
	return past <= 0 ? 0 : (Math.sign(t) * past) / (1 - TILT_QUIET);
}

/**
 * The next tilt from the last one and a new reading. The first reading is
 * taken as rest, however the phone is held, and rest keeps drifting toward
 * the current posture, so the glow answers movement and then settles.
 */
export function tiltStep(prev: TiltState | null, reading: Gravity): TiltState {
	if (!Number.isFinite(reading.x) || !Number.isFinite(reading.y))
		return prev ?? { x: 0, y: 0, restX: 0, restY: 0 };
	if (!prev) return { x: 0, y: 0, restX: reading.x, restY: reading.y };
	const restX = prev.restX + (reading.x - prev.restX) * TILT_REST;
	const restY = prev.restY + (reading.y - prev.restY) * TILT_REST;
	const targetX = tiltTarget(reading.x - restX);
	const targetY = tiltTarget(reading.y - restY);
	return {
		x: prev.x + (targetX - prev.x) * TILT_SMOOTH,
		y: prev.y + (targetY - prev.y) * TILT_SMOOTH,
		restX,
		restY,
	};
}
