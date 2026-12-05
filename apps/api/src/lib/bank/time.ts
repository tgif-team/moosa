// A bank gives only the date. If the user went through a Pause for exactly
// this amount that day and chose to continue, that moment is the purchase.
import { localDay } from "../import/values";

export type PauseMoment = {
	total: { amount: string; currency: string } | null;
	at: Date;
};

type Dated = { cents: number; currency: string; day: string };

const cents = (amount: string) => Math.round(Math.abs(Number(amount)) * 100);

const same = (a: Dated, b: Dated) =>
	a.cents === b.cents && a.currency === b.currency && a.day === b.day;

/**
 * The Pause moment for a purchase, or null when it could be another one:
 * two Pauses or two purchases with that amount on that day.
 */
export function pauseTime(
	purchase: Dated,
	pauses: PauseMoment[],
	allPurchases: Dated[],
): Date | null {
	if (allPurchases.filter((p) => same(p, purchase)).length !== 1) return null;
	const matches = pauses.filter(
		(p) =>
			p.total &&
			same(purchase, {
				cents: cents(p.total.amount),
				currency: p.total.currency,
				day: localDay(p.at),
			}),
	);
	return matches.length === 1 ? (matches[0]?.at ?? null) : null;
}
