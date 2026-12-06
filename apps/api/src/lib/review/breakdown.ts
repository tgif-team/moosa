import type {
	BreakdownResponse,
	ContributorKey,
	DailyReview,
	Transaction,
} from "@moosa/shared";
import { formatMoney } from "../money";
import { computeDailyReview, NEUTRAL } from "../score/index";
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
	type Help = NonNullable<BreakdownResponse["parts"][number]["help"]>;
	// Every purchase worth a point, under every part it sits behind.
	const found = new Map<ContributorKey, (Help & { lift: number })[]>();
	const home = new Map<string, { key: ContributorKey; lift: number }>();
	for (const c of base.contributors) {
		if (c.value === null) continue;
		const ids = [...new Set(c.transactionIds)]
			.filter((id) => byId.has(id))
			.sort(
				(a, b) =>
					Number(byId.get(b)?.money.amount) - Number(byId.get(a)?.money.amount),
			)
			.slice(0, TRIES_PER_PART);
		const list: (Help & { lift: number })[] = [];
		for (const id of ids) {
			const r = without(id);
			if (r.score === null) continue;
			const gain = r.score - base.score;
			if (gain < 1) continue;
			const partValue = partOf(r, c.key);
			// How much this part itself moves; a part that empties counts as typical.
			const lift = (partValue ?? NEUTRAL) - c.value;
			const t = byId.get(id) as Transaction;
			list.push({
				transactionId: id,
				text: helpSentence(t, r.score, gain),
				dayScore: r.score,
				gain,
				partValue,
				lift,
			});
			const was = home.get(id);
			if (!was || lift > was.lift) home.set(id, { key: c.key, lift });
		}
		found.set(c.key, list);
	}
	// One purchase is named once: under the part it moves most.
	for (const c of base.contributors) {
		if (c.value === null) continue;
		const best = (found.get(c.key) ?? [])
			.filter((h) => home.get(h.transactionId)?.key === c.key)
			.sort((a, b) => b.gain - a.gain)[0];
		parts.push({
			key: c.key,
			help: best
				? {
						transactionId: best.transactionId,
						text: best.text,
						dayScore: best.dayScore,
						gain: best.gain,
						partValue: best.partValue,
					}
				: null,
		});
	}
	return { date: input.date, parts };
}
