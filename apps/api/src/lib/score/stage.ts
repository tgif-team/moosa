import type { LearningProgress, ScoreStage } from "@moosa/shared";
import {
	FULL_STAGE_DAYS,
	LEARNING_DAYS_NEEDED,
	LEARNING_PURCHASES_NEEDED,
} from "./constants";
import { hasData, type Prepared } from "./days";

/**
 * Days with data (any transaction, fixed costs and imported history
 * included, or a Pause reflection) and flexible purchases up to and
 * including `date`. Missing days do not count.
 * As in SCORE.md's stage table: learning for data days 1–7 (and until
 * there are 10 purchases), early for data days 8–27, full from day 28.
 */
export function stageFor(
	p: Prepared,
	date: string,
): { stage: ScoreStage; learning: LearningProgress } {
	let days = 0;
	let purchases = 0;
	for (const d of p.days.values()) {
		if (d.date > date) continue;
		if (hasData(d)) days++;
		purchases += d.purchases.length;
	}
	const learning: LearningProgress = {
		daysCounted: days,
		daysNeeded: LEARNING_DAYS_NEEDED,
		purchasesCounted: purchases,
		purchasesNeeded: LEARNING_PURCHASES_NEEDED,
	};
	return { stage: stageOf(days, purchases), learning };
}

/**
 * The stage rule on its own, shared with the import summary so onboarding
 * and the Today screen never disagree.
 */
export function stageOf(daysWithData: number, purchases: number): ScoreStage {
	if (
		daysWithData <= LEARNING_DAYS_NEEDED ||
		purchases < LEARNING_PURCHASES_NEEDED
	)
		return "learning";
	return daysWithData < FULL_STAGE_DAYS ? "early" : "full";
}
