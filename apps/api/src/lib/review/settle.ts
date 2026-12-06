import type { DailyReview, PurchaseContextKind } from "@moosa/shared";
import { type AskState, askStateFor, type ScoreInput } from "../score/index";
import { addDays } from "../score/util";
import { todayIn } from "./dates";
import type { ReviewWindow } from "./load";

export type SettleState = AskState & {
	provisional: boolean;
	/** Purchases of this day answered after it settled (they never moved its score). */
	lateAnswers?: number;
};

const SETTLED: SettleState = {
	provisional: false,
	askAbout: [],
	askLeft: 0,
	askTotal: 0,
};

/**
 * "For now" (#65, #102): a day's score is settled once every purchase in
 * its ask set (at most three in all, `askSetFor`) has been answered, or
 * once the next local day has fully passed (from the day after tomorrow).
 * Until then the review says `provisional: true` and lists what is left to
 * ask about, with `askLeft` of `askTotal`. Once the day can no longer be
 * asked about (learning, or past the window) all three counts are zero.
 * Pure, and computed per request (it depends on the clock), never cached.
 */
export function settleState(
	w: ReviewWindow,
	input: ScoreInput,
	review: Pick<DailyReview, "score">,
	now: Date,
): SettleState {
	const open = todayIn(now) <= addDays(input.date, 1);
	const late = (w.transactions ?? []).filter(
		(x) => x.date === input.date && w.lateContextIds?.has(x.transaction.id),
	).length;
	const lateAnswers = late > 0 ? { lateAnswers: late } : {};
	if (!open || review.score === null) return { ...SETTLED, ...lateAnswers };
	const answered = new Set(w.purchaseContext?.keys() ?? []);
	const state = askStateFor(input, answered);
	return { provisional: state.askLeft > 0, ...state, ...lateAnswers };
}

/** The reviewed day's answered kinds, for the insight (#65). Never the note. */
export function dayKinds(
	w: ReviewWindow,
	input: ScoreInput,
): PurchaseContextKind[] {
	const kinds = input.purchaseContext ?? {};
	return w.transactions
		.filter((x) => x.date === input.date && kinds[x.transaction.id])
		.map((x) => kinds[x.transaction.id]);
}
