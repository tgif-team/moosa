import { z } from "zod";

// Issue #12: onboarding answers that have no other home. Goals live in
// goal.ts and the "normal week" chips in import.ts (user activities); this
// holds the rest plus where the user is in the flow.

/** Screen order. `done` is the hand-off screen, not counted in progress. */
export const ONBOARDING_STEPS = [
	"welcome",
	"goal",
	"week",
	"spending",
	"head_start",
	"left_over",
	"done",
] as const;

export const onboardingStepSchema = z.enum(ONBOARDING_STEPS);

export type OnboardingStep = z.infer<typeof onboardingStepSchema>;

/** Rent excluded. Ranges only, never exact numbers. */
export const TYPICAL_SPENDING_OPTIONS = [
	{ key: "under_50k", label: "Under 50k Ft" },
	{ key: "50k_100k", label: "50–100k Ft" },
	{ key: "100k_150k", label: "100–150k Ft" },
	{ key: "150k_250k", label: "150–250k Ft" },
	{ key: "250k_400k", label: "250–400k Ft" },
	{ key: "400k_plus", label: "400k+ Ft" },
	{ key: "not_sure", label: "Not sure" },
] as const;

export const typicalSpendingSchema = z.enum([
	"under_50k",
	"50k_100k",
	"100k_150k",
	"150k_250k",
	"250k_400k",
	"400k_plus",
	"not_sure",
]);

export type TypicalSpending = z.infer<typeof typicalSpendingSchema>;

/** "At the end of a usual month, you're…" Stands in for income on day 1. */
export const LEFT_OVER_OPTIONS = [
	{ key: "usually_short", label: "Usually short" },
	{ key: "about_even", label: "About even" },
	{ key: "a_bit_left", label: "A bit left" },
	{ key: "comfortably_left", label: "Comfortably left" },
	{ key: "prefer_not_to_say", label: "Prefer not to say" },
] as const;

export const leftOverSchema = z.enum([
	"usually_short",
	"about_even",
	"a_bit_left",
	"comfortably_left",
	"prefer_not_to_say",
]);

export type LeftOver = z.infer<typeof leftOverSchema>;

/**
 * PUT /api/onboarding: a partial update. A missing key is left as it is;
 * null clears an answer. `step` is where the user has got to; the server
 * keeps the furthest step, so going back never loses progress.
 */
export const onboardingUpdateSchema = z
	.object({
		typicalSpending: typicalSpendingSchema.nullable().optional(),
		leftOver: leftOverSchema.nullable().optional(),
		step: onboardingStepSchema.optional(),
	})
	.strict()
	.refine((u) => Object.keys(u).length > 0, {
		message: "Send at least one field",
	});

export type OnboardingUpdate = z.infer<typeof onboardingUpdateSchema>;

export const onboardingStateSchema = z.object({
	/** The furthest step reached; resume here. */
	step: onboardingStepSchema,
	typicalSpending: typicalSpendingSchema.nullable(),
	leftOver: leftOverSchema.nullable(),
	completed: z.boolean(),
	completedAt: z.iso.datetime().nullable(),
	updatedAt: z.iso.datetime().nullable(),
	/** Which questions have an answer (a skipped one stays false). */
	answered: z.object({
		goal: z.boolean(),
		week: z.boolean(),
		spending: z.boolean(),
		leftOver: z.boolean(),
	}),
});

export type OnboardingState = z.infer<typeof onboardingStateSchema>;

export function stepIndex(step: OnboardingStep): number {
	return ONBOARDING_STEPS.indexOf(step);
}

/** The later of two steps in the flow. */
export function furthestStep(
	a: OnboardingStep,
	b: OnboardingStep,
): OnboardingStep {
	return stepIndex(b) > stepIndex(a) ? b : a;
}
