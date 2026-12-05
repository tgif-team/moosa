import type { LearningStage } from "@moosa/shared";
import { learningFraction } from "../display";

// What the last onboarding screen shows: the learning period, or that the
// first score is ready (seeded or imported history).

export type ReviewLike = {
	stage: LearningStage;
	learning: { daysCounted: number; daysNeeded: number };
};

/** From day 28 the score is full (SCORE.md, the API's FULL_STAGE_DAYS). */
export const FULL_STAGE_DAYS = 28;

export type DoneState =
	| {
			kind: "ready";
			/** Early stage: days until the score is full. */
			sharperInDays: number | null;
	  }
	| {
			kind: "learning";
			day: number;
			total: number;
			fraction: number;
			/** Imported or bank history already counts toward the days. */
			fromHistory: boolean;
	  }
	| { kind: "learning-unknown" }
	/** The bank is still sending purchases: the score comes on Today. */
	| { kind: "syncing" };

/** Day 0 reads as "day 1 of 7": the first day is the one starting now. */
export function learningDay(daysCounted: number, daysNeeded: number): number {
	return Math.max(1, Math.min(daysCounted + 1, daysNeeded));
}

const LEARNING_DAYS_NEEDED = 7;

export function doneState(
	review: ReviewLike | null,
	importStage: LearningStage | null,
	extra: {
		/** Connected, purchases still coming in. */
		bankPending?: boolean;
		/** Days with data in the imported summary, when the review didn't load. */
		importedDays?: number | null;
	} = {},
): DoneState {
	const stage = review?.stage ?? importStage;
	const days = review?.learning.daysCounted ?? extra.importedDays ?? null;
	if (stage === "early" || stage === "full") {
		const left =
			stage === "early" && days !== null ? FULL_STAGE_DAYS - days : null;
		return { kind: "ready", sharperInDays: left && left > 0 ? left : null };
	}
	if (extra.bankPending) return { kind: "syncing" };
	if (!review && days === null) return { kind: "learning-unknown" };
	const total = review?.learning.daysNeeded ?? LEARNING_DAYS_NEEDED;
	const counted = days ?? 0;
	const day = learningDay(counted, total);
	return {
		kind: "learning",
		day,
		total,
		fraction: learningFraction(day, total),
		fromHistory: counted > 0 && importStage !== null,
	};
}

export type DoneCopy = { title: string; why: string; primary: string };

export function doneCopy(state: DoneState): DoneCopy {
	switch (state.kind) {
		case "ready": {
			const n = state.sharperInDays;
			const sharper =
				n === null
					? ""
					: n === 1
						? " It gets sharper over the next day."
						: ` It gets sharper over the next ${n} days.`;
			return {
				title: "Your first score is ready",
				why: `Your history gave Moosa enough to score your days straight away.${sharper}`,
				primary: "See your score",
			};
		}
		case "syncing":
			return {
				title: "You're all set",
				why: "Your bank is still sending your purchases. Your score appears on Today as soon as they're in.",
				primary: "Go to today",
			};
		case "learning":
			if (state.fromHistory)
				return {
					title: "You're all set",
					why: "Your history already counts. Moosa needs a few more days before your first score.",
					primary: "Go to today",
				};
			return learningCopy;
		case "learning-unknown":
			return learningCopy;
	}
}

const learningCopy: DoneCopy = {
	title: "You're all set",
	why: "We'll learn you for about a week. Your first score unlocks after that.",
	primary: "Go to today",
};

/**
 * Goals are saved one by one at the end; after a failure only the ones not
 * yet saved are sent again, so a retry never saves a goal twice.
 */
export function goalsLeftToSave<T>(cards: readonly T[], saved: number): T[] {
	return cards.slice(Math.max(0, saved));
}
