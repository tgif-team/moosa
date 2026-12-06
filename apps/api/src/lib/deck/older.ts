// The deck's older purchases (#265, #258): ones from the last 90 days that
// Moosa would most like to understand, unanswered, past yesterday. First
// those that fit one of the user's patterns ("Looks like your long
// Tuesdays"), then the biggest. Answering one never rewrites the score of a
// day that has settled (purchase-context service, `late`).
import {
	OLDER_DAYS,
	OLDER_MAX,
	type OlderPurchase,
	type PeriodRow,
	type PeriodSummary,
} from "@moosa/shared";
import { getPeriod } from "../period/load";
import { todayIn } from "../review/dates";
import { addDays } from "../score/util";

/** Pure: the older purchases to ask about, from a period summary. */
export function pickOlder(
	summary: Pick<PeriodSummary, "impulse" | "biggest">,
	through: string,
	max = OLDER_MAX,
): OlderPurchase[] {
	const open = (r: PeriodRow) =>
		r.kind === "purchase" && !r.fixed && r.said === null && r.date <= through;
	const picked = new Map<string, OlderPurchase>();
	const add = (r: PeriodRow, reason: string | null) => {
		if (!open(r) || picked.has(r.id)) return;
		picked.set(r.id, {
			transactionId: r.id,
			merchant: r.title,
			amount: r.money,
			date: r.date,
			time: r.time,
			occurredAt: r.occurredAt,
			category: r.detail,
			reason,
		});
	};
	for (const i of summary.impulse.rows)
		if (i.source === "looks") add(i.row, i.reason);
	for (const r of summary.biggest) add(r, null);
	return [...picked.values()].slice(0, max);
}

export async function olderPurchases(
	userId: string,
	now = new Date(),
): Promise<OlderPurchase[]> {
	const today = todayIn(now);
	// Today and yesterday are asked about on Today, before their score settles.
	const through = addDays(today, -2);
	const from = addDays(today, -OLDER_DAYS);
	const summary = await getPeriod(userId, {
		from,
		to: through,
		unit: "custom",
		today,
	});
	return pickOlder(summary, through);
}
