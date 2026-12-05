import {
	type LeftOver,
	leftOverSchema,
	type OnboardingDraft,
	type OnboardingState,
	type OnboardingStep,
	type OnboardingUpdate,
	onboardingDraftSchema,
	onboardingStepSchema,
	type TypicalSpending,
	typicalSpendingSchema,
} from "@moosa/shared";

/** The stored row, as far as this logic needs it. */
export type OnboardingRow = {
	step: string | null;
	typicalSpending: string | null;
	leftOver: string | null;
	draft: unknown;
	completedAt: Date | null;
	updatedAt: Date;
};

/** Answers kept by other features (goals, user activities). */
export type ElsewhereAnswers = { goals: number; hasActivities: boolean };

// A stored value that no longer matches the schema reads as unanswered.
const step = (v: string | null | undefined): OnboardingStep | null =>
	onboardingStepSchema.safeParse(v).data ?? null;
const spending = (v: string | null | undefined): TypicalSpending | null =>
	typicalSpendingSchema.safeParse(v).data ?? null;
const leftOver = (v: string | null | undefined): LeftOver | null =>
	leftOverSchema.safeParse(v).data ?? null;
const draft = (v: unknown): OnboardingDraft | null =>
	v == null ? null : (onboardingDraftSchema.safeParse(v).data ?? null);

/** GET /api/onboarding body. A user without a row has not started. */
export function toState(
	row: OnboardingRow | undefined,
	elsewhere: ElsewhereAnswers,
): OnboardingState {
	const typicalSpending = spending(row?.typicalSpending);
	const left = leftOver(row?.leftOver);
	const saved = draft(row?.draft);
	const completedAt = row?.completedAt ?? null;
	return {
		step: completedAt ? "done" : step(row?.step),
		typicalSpending,
		leftOver: left,
		completed: completedAt !== null,
		completedAt: completedAt?.toISOString() ?? null,
		updatedAt: row?.updatedAt.toISOString() ?? null,
		draft: saved,
		answered: {
			goal: elsewhere.goals > 0 || (saved?.goalCards.length ?? 0) > 0,
			activities: elsewhere.hasActivities,
			spending: typicalSpending !== null,
			leftOver: left !== null,
		},
	};
}

/** The columns to write for a PUT. Only the keys sent are changed. */
export function applyUpdate(update: OnboardingUpdate, now: Date) {
	const set: {
		updatedAt: Date;
		step?: OnboardingStep;
		typicalSpending?: TypicalSpending | null;
		leftOver?: LeftOver | null;
		draft?: OnboardingDraft | null;
	} = { updatedAt: now };
	if (update.step !== undefined) set.step = update.step;
	if (update.typicalSpending !== undefined)
		set.typicalSpending = update.typicalSpending;
	if (update.leftOver !== undefined) set.leftOver = update.leftOver;
	if (update.draft !== undefined) set.draft = update.draft;
	return set;
}

/**
 * Finishing keeps the first completion time, so a retry is harmless. The
 * draft is cleared: its goal cards are saved as real goals by then.
 */
export function completeValues(row: OnboardingRow | undefined, now: Date) {
	return {
		step: "done" as const,
		draft: null,
		completedAt: row?.completedAt ?? now,
		updatedAt: now,
	};
}

/** Onboarding can only finish with at least one saved goal. */
export function completeError(elsewhere: ElsewhereAnswers): string | null {
	return elsewhere.goals > 0
		? null
		: "Add at least one goal before finishing onboarding.";
}
