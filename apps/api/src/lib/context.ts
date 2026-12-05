import type { ContextSnapshot } from "@moosa/shared";

const TIME_ZONE = "Europe/Budapest";
// Coffee is deliberately not food.
const FOOD = new Set([
	"fast_food",
	"delivery",
	"restaurant",
	"groceries",
	"canteen",
]);
const HOUR = 3_600_000;

type Purchase = {
	id: string;
	category: string | null;
	occurredAt: Date;
	/** The source gave only a date; `occurredAt` is a noon placeholder. */
	dateOnly?: boolean;
};

export type ContextInput = {
	transaction: Purchase & {
		locationType: ContextSnapshot["locationType"] | null;
	};
	events: {
		kind: "class" | "deadline" | "all_day";
		startsAt: Date;
		endsAt: Date;
	}[];
	workouts: { startedAt: Date }[];
	transactions: Purchase[];
};

const day = (d: Date) =>
	new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(d);

function timeOfDay(d: Date): ContextSnapshot["timeOfDay"] {
	const hour = Number(
		new Intl.DateTimeFormat("en-GB", {
			timeZone: TIME_ZONE,
			hour: "2-digit",
			hourCycle: "h23",
		}).format(d),
	);
	if (hour >= 5 && hour < 12) return "morning";
	if (hour >= 12 && hour < 17) return "afternoon";
	if (hour >= 17 && hour < 22) return "evening";
	return "night";
}

export function buildContext({
	transaction,
	events,
	workouts,
	transactions,
}: ContextInput): ContextSnapshot {
	const at = transaction.occurredAt;
	const today = day(at);
	const classes = events.filter(
		(e) => e.kind === "class" && day(e.startsAt) === today,
	);
	const food = transactions.filter(
		(t) => t.id !== transaction.id && FOOD.has(t.category ?? ""),
	);
	const last = food
		.filter((t) => t.occurredAt < at)
		.sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0];
	// A placeholder time on this purchase, on the last food one, or on food
	// bought the same day makes "hours since" a made-up number.
	const unsure =
		transaction.dateOnly ||
		last?.dateOnly ||
		food.some((t) => t.dateOnly && day(t.occurredAt) === today);
	const lastFood = unsure ? 0 : (last?.occurredAt.getTime() ?? 0);
	const round = (hours: number) => Math.round(hours * 10) / 10;

	return {
		transactionId: transaction.id,
		hoursBooked: round(
			classes.reduce(
				(sum, e) => sum + (e.endsAt.getTime() - e.startsAt.getTime()) / HOUR,
				0,
			),
		),
		lastEventEnd: classes.length
			? new Date(
					Math.max(...classes.map((e) => e.endsAt.getTime())),
				).toISOString()
			: null,
		workoutToday: workouts.some((w) => day(w.startedAt) === today),
		hoursSinceLastFoodPurchase: lastFood
			? round((at.getTime() - lastFood) / HOUR)
			: null,
		deadlineWithin48h: events.some(
			(e) =>
				e.kind === "deadline" &&
				e.startsAt >= at &&
				e.startsAt.getTime() - at.getTime() <= 48 * HOUR,
		),
		timeOfDay: transaction.dateOnly ? null : timeOfDay(at),
		weekday: new Intl.DateTimeFormat("en-US", {
			timeZone: TIME_ZONE,
			weekday: "short",
		})
			.format(at)
			.toLowerCase() as ContextSnapshot["weekday"],
		locationType: transaction.locationType ?? "other",
	};
}
