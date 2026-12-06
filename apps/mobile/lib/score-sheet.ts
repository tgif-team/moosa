import type {
	BreakdownResponse,
	ContributorKey,
	TodayResponse,
} from "@moosa/shared";

/**
 * The score breakdown sheet (#266), pure so its order, shares and words are
 * tested without a phone. Opened from the big number on Today: each counted
 * part with its points and weight, the purchases behind it, and what would
 * have helped (the engine's own maths, from GET /api/breakdown).
 */

type Contributor = TodayResponse["contributors"][number];

export type SheetPart = {
	key: ContributorKey;
	value: number;
	weight: number;
	/** This part's slice of the split bar, 0..1 of the whole track. */
	share: number;
	reason: string;
	transactionIds: string[];
};

/**
 * The counted parts, the one that moved the day most first, each with its
 * slice of the split bar: its weighted value, so the slices side by side
 * fill the bar to the day's score.
 */
export function sheetParts(
	contributors: readonly Contributor[],
	score: number,
): SheetPart[] {
	const counted = contributors.filter(
		(c): c is Contributor & { value: number } => c.value !== null,
	);
	const total = counted.reduce((s, c) => s + c.value * c.weight, 0);
	const typical = 60;
	return counted
		.map((c) => ({
			key: c.key,
			value: c.value,
			weight: c.weight,
			share: total > 0 ? ((c.value * c.weight) / total) * (score / 100) : 0,
			reason: c.reason,
			transactionIds: c.transactionIds,
		}))
		.sort(
			(a, b) =>
				Math.abs(b.value - typical) * b.weight -
				Math.abs(a.value - typical) * a.weight,
		);
}

/** Why a part sat the day out, in a few words, never a bare "not counted". */
const SAT_OUT: Record<ContributorKey, string> = {
	goals: "Goals count once a goal has something to measure that day.",
	spending_rhythm:
		"Spending rhythm counts once Moosa knows what your usual days cost.",
	conscious_choices:
		"Conscious choices count Pauses and purchases you planned or bought on a whim. There were none.",
	day_fit:
		"Day fit counts only on long, deadline or workout days, so it sat this one out.",
};

/** The parts that sat the day out, each as one plain sentence. */
export function satOut(contributors: readonly Contributor[]): string[] {
	return contributors
		.filter((c) => c.value === null)
		.map((c) => SAT_OUT[c.key]);
}

/** "How yesterday scored", "How today is going", "How Wed 2 Dec scored". */
export function sheetTitle(dayLabel: string): string {
	if (dayLabel === "Today") return "How today is going";
	if (dayLabel === "Yesterday") return "How yesterday scored";
	return `How ${dayLabel} scored`;
}

/** "Counts 35%": how much of the score a part carries. */
export function weightWords(weight: number): string {
	return `counts ${Math.round(weight * 100)}%`;
}

/** The engine's help for one part, if it found something worth a point. */
export function helpFor(
	data: BreakdownResponse | undefined,
	key: ContributorKey,
) {
	return data?.parts.find((p) => p.key === key)?.help ?? null;
}

/** What Moosa is asked when the sheet's button opens it. */
export function askLine(dayLabel: string, score: number): string {
	const day =
		dayLabel === "Today" || dayLabel === "Yesterday"
			? dayLabel.toLowerCase()
			: dayLabel;
	return `Why did ${day} score ${score}, and what could I do differently?`;
}

/**
 * #258 (via #265): answers given after the day settled don't move its
 * score. `lateAnswers` lands on the review with feat/265-teach-deck; read
 * as a count or a list, so this works before and after that merge.
 */
export function lateLine(review: unknown): string | null {
	const late = (review as { lateAnswers?: unknown } | null)?.lateAnswers;
	const n =
		typeof late === "number" ? late : Array.isArray(late) ? late.length : 0;
	if (n <= 0) return null;
	return `${n} answer${n === 1 ? "" : "s"} came later, so this day's score stays as it was.`;
}
