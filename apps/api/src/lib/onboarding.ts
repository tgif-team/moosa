import {
	furthestStep,
	type LeftOver,
	leftOverSchema,
	type OnboardingState,
	type OnboardingStep,
	type OnboardingUpdate,
	onboardingStepSchema,
	type TypicalSpending,
	typicalSpendingSchema,
} from "@moosa/shared";

/** The stored row, as far as this logic needs it. */
export type OnboardingRow = {
	step: string;
	typicalSpending: string | null;
	leftOver: string | null;
	completedAt: Date | null;
	updatedAt: Date;
};

/** Answers kept by other features (goals, user activities). */
export type ElsewhereAnswers = { goals: number; hasActivities: boolean };

// A stored value that no longer matches the schema reads as unanswered.
const step = (v: string | undefined): OnboardingStep =>
	onboardingStepSchema.safeParse(v).data ?? "welcome";
const spending = (v: string | null | undefined): TypicalSpending | null =>
	typicalSpendingSchema.safeParse(v).data ?? null;
const leftOver = (v: string | null | undefined): LeftOver | null =>
	leftOverSchema.safeParse(v).data ?? null;

/** GET /api/onboarding body. A user without a row has not started. */
export function toState(
	row: OnboardingRow | undefined,
	elsewhere: ElsewhereAnswers,
): OnboardingState {
	const typicalSpending = spending(row?.typicalSpending);
	const left = leftOver(row?.leftOver);
	const completedAt = row?.completedAt ?? null;
	return {
		step: completedAt ? "done" : step(row?.step),
		typicalSpending,
		leftOver: left,
		completed: completedAt !== null,
		completedAt: completedAt?.toISOString() ?? null,
		updatedAt: row?.updatedAt.toISOString() ?? null,
		answered: {
			goal: elsewhere.goals > 0,
			week: elsewhere.hasActivities,
			spending: typicalSpending !== null,
			leftOver: left !== null,
		},
	};
}

/**
 * The columns to write for a PUT. Only the keys sent are changed; `step`
 * never moves backwards.
 */
export function applyUpdate(
	row: OnboardingRow | undefined,
	update: OnboardingUpdate,
	now: Date,
) {
	const set: {
		step: OnboardingStep;
		updatedAt: Date;
		typicalSpending?: TypicalSpending | null;
		leftOver?: LeftOver | null;
	} = {
		step: update.step
			? furthestStep(step(row?.step), update.step)
			: step(row?.step),
		updatedAt: now,
	};
	if (update.typicalSpending !== undefined)
		set.typicalSpending = update.typicalSpending;
	if (update.leftOver !== undefined) set.leftOver = update.leftOver;
	return set;
}

/** Finishing keeps the first completion time, so a retry is harmless. */
export function completeValues(row: OnboardingRow | undefined, now: Date) {
	return {
		step: "done" as const,
		completedAt: row?.completedAt ?? now,
		updatedAt: now,
	};
}

/** Onboarding can only finish with at least one saved goal (screen 2). */
export function completeError(elsewhere: ElsewhereAnswers): string | null {
	return elsewhere.goals > 0
		? null
		: "Add at least one goal before finishing onboarding.";
}
