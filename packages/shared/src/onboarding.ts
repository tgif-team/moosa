import { z } from "zod";
import { createGoalSchema } from "./goal";

// Issue #12: onboarding answers that have no other home. Goals live in
// goal.ts and the "what you do" chips in import.ts (user activities); this
// holds the rest plus where the user is in the flow.

/**
 * The signed-in onboarding steps. This is the set of keys only: the order
 * lives in the app (apps/mobile/lib/onboarding/flow.ts), so it can change
 * without a server release. `done` is the hand-off screen.
 */
export const ONBOARDING_STEPS = [
	"goal",
	"activities",
	"purchases",
	"balance",
	"spending",
	"day",
	"location",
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
 * Answers in progress that are saved elsewhere only at the end. Goals are
 * saved last (saving the first goal ends onboarding in the app shell), so the
 * confirmed goal cards wait here until then.
 */
export const onboardingDraftSchema = z
	.object({
		goalChips: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
		goalText: z.string().max(1000).default(""),
		goalCards: z.array(createGoalSchema).max(3).default([]),
	})
	.strict();

export type OnboardingDraft = z.infer<typeof onboardingDraftSchema>;

/**
 * PUT /api/onboarding: a partial update. A missing key is left as it is;
 * null clears an answer. `step` is the step the user has moved on to; the
 * app only sends it when moving forward, so it is the furthest step reached.
 */
export const onboardingUpdateSchema = z
	.object({
		typicalSpending: typicalSpendingSchema.nullable().optional(),
		leftOver: leftOverSchema.nullable().optional(),
		step: onboardingStepSchema.optional(),
		draft: onboardingDraftSchema.nullable().optional(),
	})
	.strict()
	.refine((u) => Object.keys(u).length > 0, {
		message: "Send at least one field",
	});

export type OnboardingUpdate = z.infer<typeof onboardingUpdateSchema>;

export const onboardingStateSchema = z.object({
	/** The furthest step reached; resume here. Null before the first step. */
	step: onboardingStepSchema.nullable(),
	typicalSpending: typicalSpendingSchema.nullable(),
	leftOver: leftOverSchema.nullable(),
	completed: z.boolean(),
	completedAt: z.iso.datetime().nullable(),
	updatedAt: z.iso.datetime().nullable(),
	draft: onboardingDraftSchema.nullable(),
	/** Which questions have an answer (a skipped one stays false). */
	answered: z.object({
		/** Saved goals, or confirmed goal cards still in the draft. */
		goal: z.boolean(),
		/** "What you do" chips (stored as user activities). */
		activities: z.boolean(),
		spending: z.boolean(),
		leftOver: z.boolean(),
	}),
});

export type OnboardingState = z.infer<typeof onboardingStateSchema>;
