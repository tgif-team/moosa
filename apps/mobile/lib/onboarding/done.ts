import type { LearningStage } from "@moosa/shared";
import { learningFraction } from "../display";

// What the last onboarding screen shows: the learning period, or that the
// first score is ready (seeded or imported history).

export type ReviewLike = {
	stage: LearningStage;
	learning: { daysCounted: number; daysNeeded: number };
};

export type DoneState =
	| { kind: "ready" }
	| { kind: "learning"; day: number; total: number; fraction: number }
	| { kind: "learning-unknown" };

/** Day 0 reads as "day 1 of 7": the first day is the one starting now. */
export function learningDay(daysCounted: number, daysNeeded: number): number {
	return Math.max(1, Math.min(daysCounted + 1, daysNeeded));
}

export function doneState(
	review: ReviewLike | null,
	importStage: LearningStage | null,
): DoneState {
	const stage = review?.stage ?? importStage;
	if (stage === "early" || stage === "full") return { kind: "ready" };
	if (!review) return { kind: "learning-unknown" };
	const total = review.learning.daysNeeded;
	const day = learningDay(review.learning.daysCounted, total);
	return {
		kind: "learning",
		day,
		total,
		fraction: learningFraction(day, total),
	};
}

/**
 * Goals are saved one by one at the end; after a failure only the ones not
 * yet saved are sent again, so a retry never saves a goal twice.
 */
export function goalsLeftToSave<T>(cards: readonly T[], saved: number): T[] {
	return cards.slice(Math.max(0, saved));
}
