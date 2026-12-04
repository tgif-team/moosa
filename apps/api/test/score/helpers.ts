import type { ContextSnapshot, Goal, Transaction } from "@moosa/shared";
import type { ScoreInput } from "../../src/lib/score/index";

let counter = 0;
/** Deterministic guid-shaped ids. */
export const nextId = () =>
	`00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;
export const resetIds = () => {
	counter = 0;
};

export const GOAL_LIMIT = "00000000-0000-4000-9000-000000000001";
export const GOAL_SWAP = "00000000-0000-4000-9000-000000000002";
export const GOAL_SAVE = "00000000-0000-4000-9000-000000000003";

export const limitGoal: Goal = {
	id: GOAL_LIMIT,
	type: "limit",
	originalWords: "I waste money on junk food",
	subject: "fast food and delivery",
	cap: { amount: "15000", currency: "HUF" },
	period: "week",
};

export const swapGoal: Goal = {
	id: GOAL_SWAP,
	type: "swap",
	originalWords: "eat better on gym days",
	situation: "on gym days",
	avoid: "fast food",
	prefer: "groceries",
};

export const saveGoal: Goal = {
	id: GOAL_SAVE,
	type: "save_toward",
	originalWords: "save for a ski trip",
	target: { amount: "90000", currency: "HUF" },
	by: "2027-01-31",
};

/** Budapest local time → UTC ISO (CEST until 25 Oct 2026, CET after). */
export function at(date: string, time: string): string {
	const offset = date < "2026-10-25" ? 2 : 1;
	const [h, m] = time.split(":").map(Number);
	const ms = Date.parse(`${date}T00:00:00Z`) + ((h - offset) * 60 + m) * 60_000;
	return new Date(ms).toISOString();
}

const WD = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export const weekday = (date: string) =>
	WD[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7];

export type DayCtx = {
	hoursBooked?: number;
	workout?: boolean;
	deadline?: boolean;
};

export type Built = {
	transactions: Transaction[];
	contexts: ContextSnapshot[];
};

export function makeBuilder() {
	const b: Built = { transactions: [], contexts: [] };
	const add = (
		date: string,
		time: string,
		amount: number,
		category: string | null,
		merchant: string,
		ctx: DayCtx | null = {},
	) => {
		const id = nextId();
		const occurredAt = at(date, time);
		b.transactions.push({
			id,
			money: { amount: String(Math.round(amount)), currency: "HUF" },
			merchantRaw: merchant.toUpperCase(),
			merchantName: merchant,
			category,
			occurredAt,
			source: "seed",
		});
		if (ctx) {
			const h = Number(time.slice(0, 2));
			b.contexts.push({
				transactionId: id,
				hoursBooked: ctx.hoursBooked ?? 0,
				lastEventEnd: null,
				workoutToday: ctx.workout ?? false,
				hoursSinceLastFoodPurchase: null,
				deadlineWithin48h: ctx.deadline ?? false,
				timeOfDay:
					h >= 22 || h < 4
						? "night"
						: h >= 17
							? "evening"
							: h >= 12
								? "afternoon"
								: "morning",
				weekday: weekday(date),
				locationType: "other",
			});
		}
		return id;
	};
	return { b, add };
}

export const addDays = (date: string, n: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
		.toISOString()
		.slice(0, 10);

/**
 * A steady, simple history: every day from `from` to `to` one coffee and
 * one lunch (amounts scaled by `scale`), no context. Good for isolating
 * one rule at a time.
 */
export function steadyHistory(
	add: ReturnType<typeof makeBuilder>["add"],
	from: string,
	to: string,
	scale = 1,
) {
	for (let d = from; d <= to; d = addDays(d, 1)) {
		add(d, "09:00", 1000 * scale, "coffee", "Espresso Embassy", null);
		add(d, "12:30", 3000 * scale, "restaurant", "BCE Menza", null);
	}
}

export function input(
	b: Built,
	date: string,
	extra: Partial<ScoreInput> = {},
): ScoreInput {
	return {
		date,
		transactions: b.transactions,
		contexts: b.contexts,
		goals: [limitGoal, swapGoal],
		...extra,
	};
}
