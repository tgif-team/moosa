import type { AskAbout, DailyReview, PurchaseContextKind } from "@moosa/shared";
import { askAboutFor, type ScoreInput } from "../score/index";
import { addDays } from "../score/util";
import { todayIn } from "./dates";
import type { ReviewWindow } from "./load";

/**
 * "For now" (#65): a day's score is settled once the purchases that pulled
 * it down have been answered, or once the next local day has fully passed
 * (from the day after tomorrow). Until then the review says
 * `provisional: true` and lists what to ask about. Pure, and computed per
 * request (it depends on the clock), never cached.
 */
export function settleState(
	w: ReviewWindow,
	input: ScoreInput,
	review: Pick<DailyReview, "score">,
	now: Date,
): { provisional: boolean; askAbout: AskAbout[] } {
	const open = todayIn(now) <= addDays(input.date, 1);
	if (!open || review.score === null)
		return { provisional: false, askAbout: [] };
	const answered = new Set(w.purchaseContext?.keys() ?? []);
	const askAbout = askAboutFor(input, answered);
	return { provisional: askAbout.length > 0, askAbout };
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
