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
	{ key: "purchases", path: "/onboarding/purchases", needsGoal: true },
	{ key: "day", path: "/onboarding/day", needsGoal: true },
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
 * Screens counted before the signed-in flow. None: the welcome does not
 * count, so the first question reads "1 of 3". The signed-out goal words
 * screen and the signed-in goal step share that number.
 */
export const BEFORE_FLOW = [] as const;

/** The signed-out goal words screen (app/start.tsx). */
export const GOAL_WORDS_PATH = "/start";

const questions = FLOW.filter((s) => s.key !== "done");

export function stepOf(key: OnboardingStep): FlowStep {
	const step = FLOW.find((s) => s.key === key);
	if (!step) throw new Error(`Unknown onboarding step: ${key}`);
	return step;
}

/** "2 of 3". Null on done. */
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

/** Progress on the signed-out goal words screen: it shares the goal's number. */
export function signedOutProgress(_screen: "goal_words"): {
	current: number;
	total: number;
} {
	return (
		progress("goal") ?? {
			current: BEFORE_FLOW.length + 1,
			total: BEFORE_FLOW.length + questions.length,
		}
	);
}

export function nextStep(key: OnboardingStep): FlowStep | null {
	const i = FLOW.findIndex((s) => s.key === key);
	return i >= 0 ? (FLOW[i + 1] ?? null) : null;
}

/** Null on the first step: before it are sign-up and the signed-out screens. */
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
