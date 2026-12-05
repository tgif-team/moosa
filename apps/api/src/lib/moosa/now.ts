import {
	calendarEvents,
	db,
	eq,
	moosaMessages,
	sql,
	transactionFlags,
	transactions,
	workouts,
} from "@moosa/db";
import type { ContextSnapshot, Goal } from "@moosa/shared";
import { buildContext } from "../context";
import { getUserGoals } from "../pause/goals";

export const LONG_DAY_HOURS = 5;
export const WINDOW_MIN = 90;
export const LOOKBACK_DAYS = 42;

const TIME_ZONE = "Europe/Budapest";
const HOUR = 3_600_000;
const DAY_MS = 24 * HOUR;

export type NowInput = {
	goals: Goal[];
	transactions: {
		id: string;
		category: string | null;
		occurredAt: Date;
		amount: string;
		currency: string;
		fixedCost: boolean;
	}[];
	events: { kind: "class" | "deadline"; startsAt: Date; endsAt: Date }[];
	workouts: { startedAt: Date }[];
	nudgesToday: number;
};

export type NowContext = {
	at: string;
	context: Omit<ContextSnapshot, "transactionId" | "locationType">;
	goals: { id: string; type: Goal["type"]; words: string }[];
	spentToday: { amount: string; currency: string } | null;
	nudgesToday: number;
	similar: {
		matched: number;
		of: number;
		outcome: string | null;
		label: string | null;
		longDay: boolean;
	};
};

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const weekdayFmt = new Intl.DateTimeFormat("en-US", {
	timeZone: TIME_ZONE,
	weekday: "long",
});
const clockFmt = new Intl.DateTimeFormat("en-GB", {
	timeZone: TIME_ZONE,
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
});

const day = (d: Date) => dayFmt.format(d);

function minutes(d: Date) {
	const [h, m] = clockFmt.format(d).split(":").map(Number);
	return h * 60 + m;
}

function classHours(events: NowInput["events"], date: string) {
	return events
		.filter((e) => e.kind === "class" && day(e.startsAt) === date)
		.reduce(
			(sum, e) => sum + (e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
			0,
		);
}

export function summarizeNow(input: NowInput, at: Date): NowContext {
	const past = input.transactions.filter((t) => t.occurredAt < at);
	const pastWorkouts = input.workouts.filter((w) => w.startedAt < at);
	const {
		transactionId: _id,
		locationType: _loc,
		...context
	} = buildContext({
		transaction: {
			id: "now",
			category: null,
			occurredAt: at,
			locationType: null,
		},
		events: input.events,
		workouts: pastWorkouts,
		transactions: past,
	});

	const today = day(at);
	const spent = past
		.filter((t) => !t.fixedCost && day(t.occurredAt) === today)
		.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
	const spentToday = spent.length
		? {
				amount: spent
					.reduce((sum, t) => sum + Math.abs(Number(t.amount)), 0)
					.toFixed(2),
				currency: spent[spent.length - 1].currency,
			}
		: null;

	const longDay = classHours(input.events, today) >= LONG_DAY_HOURS;
	const weekday = weekdayFmt.format(at);
	const base = Date.UTC(
		Number(today.slice(0, 4)),
		Number(today.slice(5, 7)) - 1,
		Number(today.slice(8, 10)),
	);
	const atMinutes = minutes(at);
	const counts = new Map<string, number>();
	let of = 0;
	const dayCategories: Set<string>[] = [];
	for (let n = 7; n <= LOOKBACK_DAYS; n += 7) {
		const date = new Date(base - n * DAY_MS).toISOString().slice(0, 10);
		const known =
			input.events.some((e) => day(e.startsAt) === date) ||
			past.some((t) => day(t.occurredAt) === date);
		if (!known || classHours(input.events, date) >= LONG_DAY_HOURS !== longDay)
			continue;
		of++;
		const cats = new Set<string>();
		for (const t of past) {
			if (
				t.category &&
				day(t.occurredAt) === date &&
				Math.abs(minutes(t.occurredAt) - atMinutes) <= WINDOW_MIN
			) {
				cats.add(t.category);
				counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
			}
		}
		dayCategories.push(cats);
	}
	const outcome =
		[...counts.entries()].sort(
			(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
		)[0]?.[0] ?? null;
	const matched = outcome
		? dayCategories.filter((c) => c.has(outcome)).length
		: 0;
	const label =
		of === 0 || outcome === null
			? null
			: `${matched} of your last ${of} ${longDay ? "long " : ""}${weekday}s`;

	return {
		at: at.toISOString(),
		context,
		goals: input.goals.map((g) => ({
			id: g.id,
			type: g.type,
			words: g.originalWords,
		})),
		spentToday,
		nudgesToday: input.nudgesToday,
		similar: { matched, of, outcome, label, longDay },
	};
}

export async function loadNow(
	userId: string,
	at: Date,
	today: Date = new Date(),
): Promise<NowContext> {
	const from = new Date(at.getTime() - (LOOKBACK_DAYS + 1) * DAY_MS);
	const until = new Date(at.getTime() + 48 * HOUR);
	const [goals, txRows, eventRows, workoutRows, nudgeRows] = await Promise.all([
		getUserGoals(userId),
		db
			.select({
				id: transactions.id,
				category: transactions.category,
				occurredAt: transactions.occurredAt,
				amount: transactions.amount,
				currency: transactions.currency,
				fixedCost: transactionFlags.fixedCost,
			})
			.from(transactions)
			.leftJoin(
				transactionFlags,
				eq(transactionFlags.transactionId, transactions.id),
			)
			.where(
				sql`${transactions.userId} = ${userId} and ${transactions.occurredAt} >= ${from} and ${transactions.occurredAt} < ${at}`,
			),
		db
			.select({
				kind: calendarEvents.kind,
				startsAt: calendarEvents.startsAt,
				endsAt: calendarEvents.endsAt,
			})
			.from(calendarEvents)
			.where(
				sql`${calendarEvents.userId} = ${userId} and ${calendarEvents.startsAt} >= ${from} and ${calendarEvents.startsAt} < ${until}`,
			),
		db
			.select({ startedAt: workouts.startedAt })
			.from(workouts)
			.where(
				sql`${workouts.userId} = ${userId} and ${workouts.startedAt} >= ${from} and ${workouts.startedAt} < ${at}`,
			),
		db
			.select({ createdAt: moosaMessages.createdAt })
			.from(moosaMessages)
			.where(
				sql`${moosaMessages.userId} = ${userId} and ${moosaMessages.kind} = 'nudge' and ${moosaMessages.createdAt} >= ${new Date(today.getTime() - DAY_MS - HOUR)}`,
			),
	]);
	const todayKey = day(today);
	return summarizeNow(
		{
			goals,
			transactions: txRows.map((r) => ({
				...r,
				fixedCost: r.fixedCost ?? false,
			})),
			events: eventRows.filter(
				(e): e is typeof e & { kind: "class" | "deadline" } =>
					e.kind !== "all_day",
			),
			workouts: workoutRows,
			nudgesToday: nudgeRows.filter((r) => day(r.createdAt) === todayKey)
				.length,
		},
		at,
	);
}
