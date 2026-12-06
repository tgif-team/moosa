import type {
	BreakdownResponse,
	ContributorKey,
	DailyReview,
	Transaction,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { computeDailyReview } from "../score/index";
import { merchantWords } from "../score/insight";
import type { ScoreInput } from "../score/types";
import { REVIEW_TIME_ZONE } from "./load";

/** Purchases tried per part: the biggest ones behind it. */
const TRIES_PER_PART = 4;

const time = (t: Transaction) => {
	const at = new Date(t.occurredAt);
	const hm = new Intl.DateTimeFormat("en-GB", {
		timeZone: REVIEW_TIME_ZONE,
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).format(at);
	// A bank that gives only the date stores noon: no time is better than a made-up one.
	return hm === "12:00" ? null : hm;
};

/**
 * "Letting KFC (22:40, 2 490 Ft) wait would have made the day 78, 6 points
 * higher." Moosa's voice: what you could do, never what you did wrong.
 */
export function helpSentence(
	t: Transaction,
	dayScore: number,
	gain: number,
): string {
	const when = time(t);
	const amount = formatMoney(Number(t.money.amount), t.money.currency);
	const what = `${merchantWords(t)} (${when ? `${when}, ` : ""}${amount})`;
	const points = gain === 1 ? "1 point" : `${gain} points`;
	return `Letting ${what} wait would have made the day ${dayScore}, ${points} higher.`;
}

/**
 * What would have helped each counted part of the day (#266): the score
 * engine runs the same day again without each of the biggest purchases
 * behind the part, and keeps the one that lifts the day most. Pure and
 * deterministic; the numbers are the engine's, so they are always true.
 */
export function breakdownFor(
	input: ScoreInput,
	base: DailyReview = computeDailyReview(input),
): BreakdownResponse {
	const parts: BreakdownResponse["parts"] = [];
	if (base.score === null) return { date: input.date, parts };
	const byId = new Map(input.transactions.map((t) => [t.id, t]));
	const tried = new Map<string, DailyReview>();
	const without = (id: string) => {
		let r = tried.get(id);
		if (!r) {
			r = computeDailyReview({
				...input,
				transactions: input.transactions.filter((t) => t.id !== id),
			});
			tried.set(id, r);
		}
		return r;
	};
	const partOf = (r: DailyReview, key: ContributorKey) =>
		r.contributors.find((c) => c.key === key)?.value ?? null;
	for (const c of base.contributors) {
		if (c.value === null) continue;
		const ids = [...new Set(c.transactionIds)]
			.filter((id) => byId.has(id))
			.sort(
				(a, b) =>
					Number(byId.get(b)?.money.amount) - Number(byId.get(a)?.money.amount),
			)
			.slice(0, TRIES_PER_PART);
		let best: BreakdownResponse["parts"][number]["help"] = null;
		for (const id of ids) {
			const r = without(id);
			if (r.score === null) continue;
			const gain = r.score - base.score;
			if (gain < 1 || (best && gain <= best.gain)) continue;
			const t = byId.get(id) as Transaction;
			best = {
				transactionId: id,
				text: helpSentence(t, r.score, gain),
				dayScore: r.score,
				gain,
				partValue: partOf(r, c.key),
			};
		}
		parts.push({ key: c.key, help: best });
	}
	return { date: input.date, parts };
}
