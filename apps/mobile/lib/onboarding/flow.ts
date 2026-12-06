import type { OnboardingStep } from "@moosa/shared";

// The onboarding order lives here and only here (issue #12). Screens ask this
// file for their progress, their next step and their back step, so reordering
// the array is all it takes to change the flow. The server stores step keys,
// never an order.

export type FlowStep = {
	key: OnboardingStep;
	/** Route under app/(app)/onboarding/. */
	path: string;
	/** Needs confirmed goal cards before it can be shown (resume guard). */
	needsGoal: boolean;
};

export const FLOW: readonly FlowStep[] = [
	{ key: "goal", path: "/onboarding/goal", needsGoal: false },
	{ key: "activities", path: "/onboarding/activities", needsGoal: true },
	{ key: "purchases", path: "/onboarding/purchases", needsGoal: true },
	// #270: right after the bank, which may already have given a balance.
	{ key: "balance", path: "/onboarding/balance", needsGoal: true },
	{ key: "day", path: "/onboarding/day", needsGoal: true },
	{ key: "location", path: "/onboarding/location", needsGoal: true },
	{ key: "done", path: "/onboarding/done", needsGoal: true },
];

/**
 * Steps an older app version saved that no longer have a screen. Resuming
 * from one lands on the step that took over its place.
 */
const RETIRED_STEPS: Partial<Record<OnboardingStep, OnboardingStep>> = {
	spending: "day",
	left_over: "done",
};

/**
 * Screens counted before the signed-in flow. None: the welcome and sign-up
 * do not count, so the first question reads "1 of 5".
 */
export const BEFORE_FLOW = [] as const;

/**
 * The step key the app saves on the server, which can differ from the screen
 * key. The deployed API does not know "location" or "activities" yet and
 * rejects them. "location" is saved as "day" (resuming then lands on the
 * calendar, one step earlier); "activities" as "goal" (the goal cards are
 * saved only on done, so resuming lands on the goal step again).
 * Remove this mapping once the API is deployed with the new keys.
 */
export function savedStep(key: OnboardingStep): OnboardingStep {
	if (key === "location") return "day";
	if (key === "activities") return "goal";
	// Not known to the deployed API either: resuming lands on the bank step.
	if (key === "balance") return "purchases";
	return key;
}

const questions = FLOW.filter((s) => s.key !== "done");

export function stepOf(key: OnboardingStep): FlowStep {
	const step = FLOW.find((s) => s.key === key);
	if (!step) throw new Error(`Unknown onboarding step: ${key}`);
	return step;
}

/** "2 of 5". Null on done. */
export function progress(
	key: OnboardingStep,
): { current: number; total: number } | null {
	const i = questions.findIndex((s) => s.key === key);
	if (i < 0) return null;
	return {
		current: BEFORE_FLOW.length + i + 1,
		total: BEFORE_FLOW.length + questions.length,
	};
}

export function nextStep(key: OnboardingStep): FlowStep | null {
	const i = FLOW.findIndex((s) => s.key === key);
	return i >= 0 ? (FLOW[i + 1] ?? null) : null;
}

/** Null on the first step: before it is sign-up. */
export function prevStep(key: OnboardingStep): FlowStep | null {
	const i = FLOW.findIndex((s) => s.key === key);
	return i > 0 ? (FLOW[i - 1] ?? null) : null;
}

/**
 * Where a reopened app picks up: the furthest step the server saw, unless
 * that step needs goal cards that are not there (then back to the goal).
 */
export function resumeStep(
	saved: OnboardingStep | null | undefined,
	hasGoalCards: boolean,
): FlowStep {
	const first = FLOW[0] as FlowStep;
	const key = saved ? (RETIRED_STEPS[saved] ?? saved) : undefined;
	const step = key ? FLOW.find((s) => s.key === key) : undefined;
	if (!step) return first;
	if (step.needsGoal && !hasGoalCards) return stepOf("goal");
	return step;
}
