// Demo persona: a Budapest university student. All of this is mock data.
// Pure and deterministic: the same `now` always gives the same result.
// Shapes follow packages/shared (transaction, goal, context location types).
import { createHash } from "node:crypto";

export type Category =
	| "groceries"
	| "coffee"
	| "canteen"
	| "restaurant"
	| "fast_food"
	| "delivery"
	| "bars"
	| "transport"
	| "shopping"
	| "entertainment"
	| "subscription";

export type LocationType = "campus" | "home" | "gym" | "other";

export type SeedTransaction = {
	id: string;
	money: { amount: string; currency: "HUF" };
	merchantRaw: string;
	merchantName: string;
	category: Category;
	occurredAt: string;
	locationType: LocationType;
	source: "seed";
};

export type SeedCalendarEvent = {
	id: string;
	kind: "class" | "deadline";
	title: string;
	startsAt: string;
	endsAt: string;
	source: "seed";
};

export type SeedWorkout = {
	id: string;
	startedAt: string;
	endedAt: string;
	source: "seed";
};

export const SEED_GOAL = {
	type: "limit",
	originalWords: "spend less on delivery",
	subject: "delivery",
	// #240: sized from her spending, 15 % under her usual of about 7 500 Ft a
	// week (the last four full weeks), as Moosa proposes it for "spend less".
	cap: { amount: "6500", currency: "HUF" },
	period: "week",
} as const;

/**
 * #272: what the Tuesday nudge speaks to, so a better pick visibly moves a
 * goal ("1 800 Ft back toward Japan"). No transfers are seeded, so the goal
 * reads as untracked in the score and moves only through kept money.
 */
export const SEED_SAVE_GOAL = {
	type: "save_toward",
	originalWords: "Japan trip next summer",
	target: { amount: "300000", currency: "HUF" },
	by: "2027-07-01",
} as const;

/**
 * #272: the long-Tuesday fast food is always the same Burger King, so the
 * pattern reads at shop level ("Burger King, Tuesdays around 17:25").
 */
const TUESDAY_BURGER: Merchant = [
	"BK 0423 BUDAPEST",
	"Burger King",
	3290,
	3690,
];

const DAYS = 42;
const TIME_ZONE = "Europe/Budapest";

type Merchant = [raw: string, name: string, min: number, max: number];

const MERCHANTS: Record<Category, Merchant[]> = {
	groceries: [
		["SPAR 0214 BUDAPEST", "Spar", 1500, 7500],
		["LIDL 0087 BUDAPEST IX", "Lidl", 2500, 9500],
		["ALDI 112 BUDAPEST", "Aldi", 2000, 8000],
	],
	coffee: [
		["ESPRESSO EMBASSY BP", "Espresso Embassy", 900, 1900],
		["COSTA COFFEE FOVAM TER", "Costa Coffee", 990, 2100],
	],
	canteen: [["CORVINUS MENZA", "University canteen", 1600, 2600]],
	restaurant: [
		["PADTHAI WOKBAR 03", "Padthai Wokbar", 2900, 4800],
		["KARAVAN STREETFOOD", "Karaván", 3200, 5500],
	],
	fast_food: [
		["BK 0423 BUDAPEST", "Burger King", 2400, 4200],
		["MCDONALDS 118 KALVIN", "McDonald's", 2100, 3900],
		["KFC CORVIN PLAZA", "KFC", 2500, 4300],
	],
	delivery: [
		["WOLT HELSINKI FI", "Wolt", 4200, 7800],
		["FOODORA HU BUDAPEST", "Foodora", 4000, 7200],
	],
	bars: [
		["SZIMPLA KERT BP", "Szimpla Kert", 2800, 7500],
		["INSTANT-FOGAS BP", "Instant-Fogas", 2500, 8000],
	],
	transport: [
		["BKK FUTAR APP", "BKK", 450, 900],
		["BOLT.EU/O/2611", "Bolt", 1800, 4200],
	],
	shopping: [
		["DM 3041 BUDAPEST", "dm", 1500, 6500],
		["DECATHLON CORVIN", "Decathlon", 3000, 14000],
		["LIBRI CORVIN PLAZA", "Libri", 3500, 8500],
	],
	entertainment: [["CINEMA CITY ARENA", "Cinema City", 2400, 4600]],
	subscription: [
		["SPOTIFY STOCKHOLM", "Spotify", 1990, 1990],
		["NETFLIX.COM", "Netflix", 3490, 3490],
	],
};

// Weekday (0 = Sunday) -> classes as [start, end, title]. Tuesday is the long day.
const TIMETABLE: Record<number, [string, string, string][]> = {
	1: [["10:00", "13:00", "Statistics"]],
	2: [
		["08:00", "11:10", "Accounting"],
		["11:40", "14:50", "Finance"],
		["15:20", "17:00", "Business Informatics"],
	],
	3: [["11:40", "14:50", "Probability"]],
	4: [
		["09:50", "13:00", "Finance seminar"],
		["13:40", "15:10", "English"],
	],
	5: [["09:00", "11:00", "Economics"]],
};
/**
 * #145: days far heavier than this persona's usual (not the weekly long
 * Tuesday): [weekday, k-th latest one before today, extra classes]. Each ends
 * in a quick dinner after the last class: fast food on the way home, except
 * the latest Monday (the demo's demanding day: booked until 19:30), which
 * ends in delivery at home. The fast-food days end late but stay under 5
 * booked hours, so the planted long-Tuesday pattern stays the strongest
 * fast-food pattern on the Patterns screen.
 */
const HEAVY_DAYS: [number, number, [string, string, string][]][] = [
	[
		1,
		1,
		[
			["14:00", "17:10", "Group project workshop"],
			["17:40", "19:30", "Statistics consultation"],
		],
	],
	[5, 2, [["16:30", "19:15", "Business simulation"]]],
	[3, 2, [["18:10", "19:40", "Probability: extra session"]]],
	[1, 3, [["17:50", "19:30", "Case competition briefing"]]],
	[3, 4, [["18:00", "19:45", "Probability: extra session"]]],
];
/** #145: Sunday-morning gym sessions, the k-th latest Sundays (once a week since the membership). */
const TRAINING_SUNDAYS = [1, 2, 3, 4, 5];
/** The one of them she bought groceries and cooked after. */
const TRAINING_COOKED = 3;

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Stable GUID for a seeded row. Scope per user when inserting. */
function seedId(key: string) {
	const h = createHash("sha256").update(`moosa-seed:${key}`).digest("hex");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Calendar date (YYYY-MM-DD) of an instant in Budapest. */
export function localDate(instant: Date) {
	return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(
		instant,
	);
}

export const addDays = (date: string, days: number) =>
	new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000)
		.toISOString()
		.slice(0, 10);

/** Budapest wall-clock time -> ISO instant, DST-safe for daytime and evening. */
export function at(date: string, time: string) {
	const guess = new Date(`${date}T${time}:00Z`);
	const offset = new Intl.DateTimeFormat("en-US", {
		timeZone: TIME_ZONE,
		timeZoneName: "longOffset",
	})
		.formatToParts(guess)
		.find((p) => p.type === "timeZoneName")
		?.value.replace("GMT", "");
	return new Date(`${date}T${time}:00${offset || "+00:00"}`).toISOString();
}

export function buildPersona(now: Date = new Date()) {
	const today = localDate(now);
	// Reseeded per date, so a past day keeps its data when "today" moves on.
	let rand = mulberry32(0);
	const int = (min: number, max: number) =>
		min + Math.floor(rand() * (max - min + 1));
	const pick = <T>(list: T[]) => list[int(0, list.length - 1)] as T;
	const chance = (p: number) => rand() < p;

	const transactions: SeedTransaction[] = [];
	const calendarEvents: SeedCalendarEvent[] = [];
	const workouts: SeedWorkout[] = [];
	const yesterday = addDays(today, -1);
	let longDays = 0;

	const dates = Array.from({ length: DAYS }, (_, i) =>
		addDays(today, i - DAYS),
	);
	/** The k-th latest `wd` in the window (1 = the latest). */
	const latest = (wd: number, k: number) =>
		dates.filter((d) => weekday(d) === wd).at(-k);
	const heavy = new Map(
		HEAVY_DAYS.map(([wd, k, extra]) => [latest(wd, k), extra] as const),
	);
	const demandingDay = latest(1, 1);
	const training = new Map(
		TRAINING_SUNDAYS.map((k) => [latest(0, k), k] as const),
	);
	// D1: the second-latest Thursday deadline's delivery came on its eve.
	const eveDelivery = dates
		.filter((d) => weekday(d) === 4 && biweeklyDeadline(d))
		.at(-2);

	for (const date of dates) {
		rand = mulberry32(Number(date.replaceAll("-", "")));
		const day = weekday(date);
		const weekend = day === 0 || day === 6;
		const isYesterday = date === yesterday;
		// A deadline every other Thursday, plus one yesterday for the demo.
		const deadline = isYesterday || (day === 4 && biweeklyDeadline(date));
		const extraClasses = heavy.get(date);
		const dayTx: SeedTransaction[] = [];

		const buy = (
			category: Category,
			time: string,
			locationType: LocationType,
			merchant = pick(MERCHANTS[category]),
		) => {
			const [merchantRaw, merchantName, min, max] = merchant;
			dayTx.push({
				id: "",
				money: {
					amount: String(Math.round(int(min, max) / 10) * 10),
					currency: "HUF",
				},
				merchantRaw,
				merchantName,
				category,
				occurredAt: at(date, time),
				locationType,
				source: "seed",
			});
		};
		const around = (hour: number) =>
			`${String(hour).padStart(2, "0")}:${String(int(0, 59)).padStart(2, "0")}`;

		for (const [n, [start, end, title]] of [
			...(TIMETABLE[day] ?? []),
			...(extraClasses ?? []),
		].entries()) {
			calendarEvents.push({
				id: seedId(`class-${date}-${n}`),
				kind: "class",
				title,
				startsAt: at(date, start),
				endsAt: at(date, end),
				source: "seed",
			});
		}
		if (deadline) {
			calendarEvents.push({
				id: seedId(`deadline-${date}`),
				kind: "deadline",
				title: "Moodle: assignment due",
				startsAt: at(date, "23:59"),
				endsAt: at(date, "23:59"),
				source: "seed",
			});
		}
		const trainingWeek = training.get(date);
		if (trainingWeek !== undefined) {
			workouts.push({
				id: seedId(`gym-${date}`),
				startedAt: at(date, "10:30"),
				endedAt: at(date, "11:45"),
				source: "seed",
			});
		}

		if (day === 2) {
			// Pattern 1: long day, nothing to eat since morning, fast food on the way home.
			// #272: the one exception is the oldest Tuesday, so the latest ones
			// make a clean streak ("5 weeks in a row").
			longDays += 1;
			buy("coffee", around(7), "other");
			if (longDays === 1) buy("groceries", around(18), "home");
			else {
				// Drawn and dropped, so the rest of the day's draws stay the same.
				pick(MERCHANTS.fast_food);
				buy("fast_food", `17:2${int(0, 9)}`, "other", TUESDAY_BURGER);
			}
		} else if (weekend) {
			if (chance(0.6)) buy("groceries", around(11), "home");
			if (trainingWeek !== undefined) {
				// Home from the gym, hungry, nothing in the fridge: delivery.
				if (trainingWeek === TRAINING_COOKED)
					buy("groceries", `12:1${int(0, 9)}`, "other");
				else buy("delivery", `12:4${int(0, 9)}`, "home");
			} else if (chance(0.5)) buy("restaurant", around(13), "other");
			// Pattern 3: weekend nights out (joy spending, marked fine).
			if (day === 6 || chance(0.3)) {
				buy("bars", around(22), "other");
				if (chance(0.5)) buy("bars", around(23), "other");
				if (chance(0.5))
					buy("transport", "23:58", "other", MERCHANTS.transport[1]);
			}
		} else {
			if (chance(0.6)) buy("coffee", around(9), "campus");
			buy("canteen", around(13), "campus");
			const lastClass = extraClasses?.at(-1)?.[1];
			if (lastClass) {
				// A day far heavier than usual: a quick dinner after the last class.
				const after = addMinutes(lastClass, int(25, 50));
				// One meal, not a feast: under the cap for a get-through purchase.
				if (date === demandingDay)
					buy("delivery", addMinutes(lastClass, 70), "home", [
						"FOODORA HU BUDAPEST",
						"Foodora",
						4200,
						5200,
					]);
				else buy("fast_food", after, "other");
			} else if (chance(0.5)) buy("groceries", around(19), "home");
			if (chance(0.35)) buy("transport", around(8), "other");
		}

		// Pattern 2: deadline night, late delivery (once on the eve instead, D1).
		if (deadline && date !== eveDelivery) buy("delivery", around(22), "home");
		if (eveDelivery && date === addDays(eveDelivery, -1))
			buy("delivery", around(22), "home");

		if (chance(0.12)) buy("shopping", around(16), "other");
		if (chance(0.05)) buy("entertainment", around(20), "other");
		if (date.endsWith("-05"))
			buy("subscription", "06:00", "home", MERCHANTS.subscription[0]);
		if (date.endsWith("-12"))
			buy("subscription", "06:00", "home", MERCHANTS.subscription[1]);

		if (isYesterday) {
			// Always 3-5 transactions, one of them the off-goal delivery.
			if (dayTx.length < 3) buy("coffee", around(9), "campus");
			if (dayTx.length < 3) buy("canteen", around(13), "campus");
			while (dayTx.length > 5) {
				dayTx.splice(
					dayTx.findIndex((t) => t.category !== "delivery"),
					1,
				);
			}
		}

		dayTx.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
		transactions.push(
			...dayTx.map((t, n) => ({ ...t, id: seedId(`tx-${date}-${n}`) })),
		);
	}

	return {
		goal: SEED_GOAL,
		saveGoal: SEED_SAVE_GOAL,
		transactions,
		calendarEvents,
		workouts,
	};
}

/** A Moodle deadline every other Thursday. */
function biweeklyDeadline(date: string) {
	return Math.floor(Date.parse(date) / (7 * 86_400_000)) % 2 === 0;
}

/** "19:30" plus `minutes`, as "HH:MM" (same day). */
function addMinutes(time: string, minutes: number) {
	const [h, m] = time.split(":").map(Number) as [number, number];
	const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
	return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function weekday(date: string) {
	return new Date(`${date}T12:00:00Z`).getUTCDay();
}

/**
 * The persona's gym membership (#145): a monthly payment on the same day of
 * the month, the last one 5 days ago, so the 42 days always hold two. Kept
 * out of `buildPersona`, whose days the score and pattern tests read, and
 * added by `seedUser`. A "subscription", so the score leaves it out as a
 * fixed cost.
 */
export function buildGymMembership(now: Date = new Date()): SeedTransaction[] {
	const last = addDays(localDate(now), -5);
	const [y, m, d] = last.split("-").map(Number) as [number, number, number];
	const day = Math.min(d, 28);
	const pad = (n: number) => String(n).padStart(2, "0");
	const previous = m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`;
	return [`${previous}-${pad(day)}`, `${y}-${pad(m)}-${pad(day)}`].map(
		(date) => ({
			id: seedId(`gym-membership-${date}`),
			money: { amount: "12990", currency: "HUF" },
			merchantRaw: "CORVIN FITNESS BUDAPEST",
			merchantName: "Corvin Fitness",
			category: "subscription",
			occurredAt: at(date, "07:00"),
			locationType: "gym",
			source: "seed",
		}),
	);
}
