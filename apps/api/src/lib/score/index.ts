import { type DailyReview, tierForScore } from "@moosa/shared";
import { calibratedScore, calibrationFor } from "./calibrate";
import { goalCheckIns, todaysRoom } from "./checkin";
import { rawDay } from "./composite";
import { prepare } from "./days";
import { learningInsight, placeholderInsight } from "./insight";
import { stageFor } from "./stage";
import type { ScoreInput } from "./types";

export {
	type AskState,
	askAboutFor,
	askSetFor,
	askStateFor,
	type Penalised,
	penalisedFor,
} from "./ask";
export type { Calibration } from "./calibrate";
export * from "./constants";
export type {
	ExceptionDay,
	GoalMatch,
	HardDayMark,
	ScoreInput,
	ScoreReflection,
} from "./types";

/**
 * The daily review for `input.date` (docs/SCORE.md): stage, score, tier,
 * the four contributors, a placeholder insight, goal check-ins and today's
 * room. Pure: the same input always gives the same output.
 */
export function computeDailyReview(input: ScoreInput): DailyReview {
	const p = prepare(input);
	const { stage, learning } = stageFor(p, input.date);
	const checkIns = goalCheckIns(p);
	const room = todaysRoom(checkIns);
	if (stage === "learning") {
		return {
			date: input.date,
			stage,
			learning,
			score: null,
			tier: null,
			contributors: [],
			insight: learningInsight(learning),
			goalCheckIns: checkIns,
			todaysRoom: room,
		};
	}
	const day = rawDay(p, input.date);
	const score = calibratedScore(day.raw, calibrationFor(p, input.date));
	const contributors = day.contributors.map((c) => ({
		key: c.key,
		value: c.value === null ? null : Math.round(c.value),
		weight: Math.round(c.weight * 1000) / 1000,
		reason: c.reason,
		transactionIds: c.transactionIds,
	}));
	return {
		date: input.date,
		stage,
		learning,
		score,
		tier: tierForScore(score),
		contributors,
		insight: placeholderInsight(contributors, room, p.currency),
		goalCheckIns: checkIns,
		todaysRoom: room,
	};
}

/** The calibration and raw composite behind a review, for debugging and tests. */
export function explainScore(input: ScoreInput) {
	const p = prepare(input);
	return {
		raw: rawDay(p, input.date),
		calibration: calibrationFor(p, input.date),
	};
}
