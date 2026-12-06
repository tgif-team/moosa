import type { OnboardingStep } from "@moosa/shared";

// The onboarding order lives here and only here (issue #12). Screens ask this
// file for their progress, their next step and their back step, so reordering
// the array is all it takes to change the flow. The server stores step keys,
// never an order.

export type FlowStep = {
	key: OnboardingStep;
	/** Route under app/(app)/onboarding/. */
	path: string;
	/** Shows a visible "Skip" in the header. */
	skippable: boolean;
	/** Needs confirmed goal cards before it can be shown (resume guard). */
	needsGoal: boolean;
};

export const FLOW: readonly FlowStep[] = [
	{ key: "goal", path: "/onboarding/goal", skippable: false, needsGoal: false },
	{
		key: "purchases",
		path: "/onboarding/purchases",
		skippable: true,
		needsGoal: true,
	},
	// #270: right after the bank, which may already have given a balance.
	{
		key: "balance",
		path: "/onboarding/balance",
		skippable: true,
		needsGoal: true,
	},
	{
		key: "spending",
		path: "/onboarding/spending",
		skippable: true,
		needsGoal: true,
	},
	{ key: "day", path: "/onboarding/day", skippable: true, needsGoal: true },
	{
		key: "left_over",
		path: "/onboarding/left-over",
		skippable: true,
		needsGoal: true,
	},
	{ key: "done", path: "/onboarding/done", skippable: false, needsGoal: true },
];

/**
 * Screens a new user passes before the signed-in flow. They count toward
 * progress, so the first question already shows a part-filled indicator ("a
 * head start makes people more likely to finish"). After the welcome comes the
 * signed-out half of the goal step (GOAL_WORDS_PATH: the chips and own words,
 * kept on the device), then sign-up, which is not a numbered step, then the
 * signed-in goal step with the drafted cards. Both halves of the goal share
 * one number.
 */
export const BEFORE_FLOW = ["welcome"] as const;

/** The signed-out goal words screen (app/start.tsx). */
export const GOAL_WORDS_PATH = "/start";

const questions = FLOW.filter((s) => s.key !== "done");

export function stepOf(key: OnboardingStep): FlowStep {
	const step = FLOW.find((s) => s.key === key);
	if (!step) throw new Error(`Unknown onboarding step: ${key}`);
	return step;
}

/** "2 of 6": the signed-out welcome counts as step 1. Null on done. */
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

/** Progress on the signed-out screens: welcome is 1, the goal words share the goal's number. */
export function signedOutProgress(screen: "welcome" | "goal_words"): {
	current: number;
	total: number;
} {
	const total = BEFORE_FLOW.length + questions.length;
	if (screen === "welcome") return { current: 1, total };
	return progress("goal") ?? { current: BEFORE_FLOW.length + 1, total };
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
	const step = saved ? FLOW.find((s) => s.key === saved) : undefined;
	if (!step) return first;
	if (step.needsGoal && !hasGoalCards) return stepOf("goal");
	return step;
}
