import type {
	ContextSnapshot,
	Goal,
	PurchaseContextKind,
	Transaction,
} from "@moosa/shared";
import {
	BASELINE_MAX_DAYS,
	CALIBRATION_WINDOW_DAYS,
	DEFAULT_CURRENCY,
	LATE_NIGHT_END,
	LATE_NIGHT_START,
	LONG_DAY_HOURS,
	REFLECTION_AMOUNT_TOLERANCE,
	SCORE_TIME_ZONE,
} from "./constants";
import { goalPhrases, type MatchSide, matchGoals } from "./match";
import type { ExceptionDay, ScoreInput, ScoreReflection } from "./types";
import { addDays, localParts, normalise } from "./util";

export type Purchase = {
	t: Transaction;
	amount: number;
	date: string;
	hour: number;
	category: string | null;
	context: ContextSnapshot | null;
	fixed: boolean;
	/** Planned, needed or a treat on purpose (#65): the costs go, +6, conscious. */
	planned: boolean;
	/** What the user said was going on (#65), if anything; "rough_day" for a hard-day excuse (#145). */
	said: PurchaseContextKind | null;
	fine: string | null;
	/** #145: the day-load reason when `said` is an automatic hard-day excuse, else null. */
	auto: string | null;
	night: boolean;
	goals: Map<string, MatchSide>;
	/** A Pause reflection where the user continued to this purchase. */
	reflection: ScoreReflection | null;
};

export type DayFeatures = {
	longDay: boolean;
	deadline: boolean;
	workout: boolean;
};

export type DayData = {
	date: string;
	/** Flexible purchases only (fixed costs left out). */
	purchases: Purchase[];
	flexSpend: number;
	/** Any transaction at all, fixed costs included. */
	transactionCount: number;
	reflections: ScoreReflection[];
	exception: ExceptionDay | null;
	/** Null when none of the day's purchases had a context snapshot. */
	features: DayFeatures | null;
};

export type Prepared = {
	date: string;
	timeZone: string;
	reviewIsToday: boolean;
	currency: string;
	goals: Goal[];
	days: Map<string, DayData>;
	/** First local day with any data, or null. */
	firstDataDate: string | null;
	saving: ScoreInput["saving"];
};

/** Kinds that count as a planned purchase (#65). */
export const PLANNED_KINDS: readonly PurchaseContextKind[] = [
	"planned",
	"needed",
	"treat",
];

const plansLike = (k: PurchaseContextKind | undefined) =>
	k !== undefined && PLANNED_KINDS.includes(k);

export const categoryKey = (c: string | null | undefined) =>
	c ? normalise(c).replace(/ /g, "_") : null;

function pickCurrency(input: ScoreInput): string {
	if (input.currency) return input.currency;
	for (const g of input.goals) {
		if (g.type === "limit") return g.cap.currency;
		if (g.type === "save_toward") return g.target.currency;
	}
	const counts = new Map<string, number>();
	for (const t of input.transactions)
		counts.set(t.money.currency, (counts.get(t.money.currency) ?? 0) + 1);
	let best = DEFAULT_CURRENCY;
	let n = 0;
	for (const [c, k] of [...counts].sort()) if (k > n) [best, n] = [c, k];
	return best;
}

function emptyDay(date: string): DayData {
	return {
		date,
		purchases: [],
		flexSpend: 0,
		transactionCount: 0,
		reflections: [],
		exception: null,
		features: null,
	};
}

/** Buckets everything into local days for the window the engine looks at. */
export function prepare(input: ScoreInput): Prepared {
	const timeZone = input.timeZone ?? SCORE_TIME_ZONE;
	const currency = pickCurrency(input);
	// Oldest day any computation can touch: calibration days look back a full baseline window.
	const from = addDays(
		input.date,
		-(BASELINE_MAX_DAYS + CALIBRATION_WINDOW_DAYS),
	);
	const inWindow = (d: string) => d >= from && d <= input.date;

	const days = new Map<string, DayData>();
	const day = (d: string) => {
		let x = days.get(d);
		if (!x) {
			x = emptyDay(d);
			days.set(d, x);
		}
		return x;
	};

	const contexts = new Map(input.contexts.map((c) => [c.transactionId, c]));
	const fixedIds = new Set(input.fixedCosts?.transactionIds ?? []);
	const fixedCats = new Set(
		(input.fixedCosts?.categories ?? []).map((c) => categoryKey(c)),
	);
	const planned = new Set(input.plannedTransactionIds ?? []);
	const said = input.purchaseContext ?? {};
	const hardDay = input.hardDay ?? {};
	const phrases = goalPhrases(input.goals);

	const sorted = [...input.transactions].sort(
		(a, b) =>
			a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id),
	);
	for (const t of sorted) {
		if (t.money.currency !== currency) continue;
		const { date, hour } = localParts(t.occurredAt, timeZone);
		if (!inWindow(date)) continue;
		const d = day(date);
		d.transactionCount++;
		const category = categoryKey(t.category);
		const fixed =
			fixedIds.has(t.id) || (category !== null && fixedCats.has(category));
		if (fixed) continue;
		const context = contexts.get(t.id) ?? null;
		const userKind = said[t.id] ?? (planned.has(t.id) ? "planned" : undefined);
		// #145: an automatic "Rough day" only where the user gave no kind.
		const mark = hardDay[t.id];
		const auto = !userKind && mark?.band === "excuse" ? mark.reason : null;
		const kind = userKind ?? (auto !== null ? "rough_day" : undefined);
		const night = context
			? context.timeOfDay === "night"
			: hour >= LATE_NIGHT_START || hour < LATE_NIGHT_END;
		const p: Purchase = {
			t,
			amount: Number(t.money.amount),
			date,
			hour,
			category,
			context,
			fixed,
			planned: plansLike(kind),
			said: kind ?? null,
			fine: input.fineLabels?.[t.id] ?? null,
			auto,
			night,
			goals: matchGoals(t, input.goals, phrases, input.goalMatches?.[t.id]),
			reflection: null,
		};
		d.purchases.push(p);
		d.flexSpend += p.amount;
		if (context) {
			const f = d.features ?? {
				longDay: false,
				deadline: false,
				workout: false,
			};
			f.longDay ||= context.hoursBooked >= LONG_DAY_HOURS;
			f.deadline ||= context.deadlineWithin48h;
			f.workout ||= context.workoutToday;
			d.features = f;
		}
	}

	const reflections = [...(input.reflections ?? [])].sort((a, b) =>
		a.reflectedAt.localeCompare(b.reflectedAt),
	);
	for (const r of reflections) {
		const { date } = localParts(r.reflectedAt, timeZone);
		if (!inWindow(date)) continue;
		const d = day(date);
		d.reflections.push(r);
		if (r.decision !== "continued") continue;
		let target = r.transactionId
			? d.purchases.find((p) => p.t.id === r.transactionId)
			: undefined;
		if (!target && !r.transactionId && r.total) {
			const total = Number(r.total.amount);
			target = d.purchases.find(
				(p) =>
					!p.reflection &&
					p.category === categoryKey(r.category) &&
					Math.abs(p.amount - total) <= total * REFLECTION_AMOUNT_TOLERANCE,
			);
		}
		if (target && !target.reflection) target.reflection = r;
	}

	for (const e of input.exceptionDays ?? []) {
		if (inWindow(e.date)) day(e.date).exception = e;
	}

	let firstDataDate: string | null = null;
	for (const d of days.values()) {
		const hasData = d.transactionCount > 0 || d.reflections.length > 0;
		if (hasData && (firstDataDate === null || d.date < firstDataDate))
			firstDataDate = d.date;
	}

	return {
		date: input.date,
		timeZone,
		reviewIsToday: input.reviewIsToday ?? false,
		currency,
		goals: input.goals,
		days,
		firstDataDate,
		saving: input.saving,
	};
}

export const dayOf = (p: Prepared, date: string): DayData =>
	p.days.get(date) ?? emptyDay(date);

export const hasData = (d: DayData) =>
	d.transactionCount > 0 || d.reflections.length > 0;
