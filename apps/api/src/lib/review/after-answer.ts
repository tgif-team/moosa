import type { PurchaseContextResponse } from "@moosa/shared";
import type { PatternStore } from "../patterns/store";
import { computeDailyReview } from "../score/index";
import { privacySettings } from "../settings";
import { type AiDecisionStore, storedDecisions } from "./ai-decide";
import type { HardDayStore } from "./hard-day";
import { buildWindow, loadRawWindow, scoreInputFor } from "./load";
import { settleState } from "./settle";

export type DayAfterAnswer = Omit<PurchaseContextResponse, "context">;

/**
 * #102: the day a purchase belongs to, right after its context answer was
 * saved or removed: score, tier, "for now" and what is left to ask. The
 * same maths as `GET /api/review` (`getDailyReview`) on the same stored
 * data, but nothing it would wait for: no calendar refresh, no new AI goal
 * matching or event classification (stored decisions only, see
 * `storedDecisions`), no insight, no cache write. So it answers in well
 * under a second with the AI setting on.
 *
 * The next `GET /api/review` for that day gives the same score unless that
 * load first decides something new: an AI goal match or calendar title
 * still undecided (a purchase that arrived since the last review load, or
 * a model call that failed then), a calendar link refreshed with changed
 * events, or a new purchase. Then the GET is the newer truth, and its
 * fingerprint differs, so it never serves this answer's numbers from cache.
 */
export async function dayAfterAnswer(
	userId: string,
	date: string,
	now: Date,
	deps: {
		store?: AiDecisionStore;
		hardDayStore?: HardDayStore;
		patternStore?: Pick<PatternStore, "list">;
	} = {},
): Promise<DayAfterAnswer> {
	const [raw, settings] = await Promise.all([
		loadRawWindow(userId, date, date),
		privacySettings(userId),
	]);
	const base = buildWindow(raw, date, date);
	const w = {
		...base,
		...(await storedDecisions(
			userId,
			base,
			settings,
			deps.store,
			deps.hardDayStore,
			deps.patternStore,
		)),
	};
	const input = scoreInputFor(w, date);
	const review = computeDailyReview(input);
	return {
		date,
		score: review.score,
		tier: review.tier,
		...settleState(w, input, review, now),
	};
}
