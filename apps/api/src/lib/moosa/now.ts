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
import { sharesOf, yourPart } from "../money/splits";
import { LOOKBACK_DAYS, type Similar, similarDays } from "../patterns/similar";
import { fineCategories } from "../patterns/store";
import { getUserGoals } from "../pause/goals";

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
		/** The source gave only a date: never counts toward a time window. */
		dateOnly?: boolean;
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
	similar: Similar;
	/** Categories the user marked "fine for me" (#67): never nudged about. */
	fine?: string[];
};

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE });
const day = (d: Date) => dayFmt.format(d);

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
		similar: similarDays({ transactions: past, events: input.events, at }),
	};
}

/** Verdicts are an extra: failing to read them must not stop a nudge. */
export async function fineOrNone(
	userId: string,
	read: (userId: string) => Promise<Iterable<string>> = fineCategories,
): Promise<string[]> {
	try {
		return [...(await read(userId))];
	} catch {
		console.warn("[moosa] verdicts not read");
		return [];
	}
}

export async function loadNow(
	userId: string,
	at: Date,
	today: Date = new Date(),
): Promise<NowContext> {
	const from = new Date(at.getTime() - (LOOKBACK_DAYS + 1) * DAY_MS);
	const until = new Date(at.getTime() + 48 * HOUR);
	// Never rejects, so it can run beside the queries below.
	const fine = fineOrNone(userId);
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
				dateOnly: transactionFlags.dateOnly,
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
	const now = summarizeNow(
		{
			goals,
			transactions: yourPart(txRows, await sharesOf(userId)).map((r) => ({
				...r,
				fixedCost: r.fixedCost ?? false,
				dateOnly: r.dateOnly ?? false,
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
	return { ...now, fine: await fine };
}
