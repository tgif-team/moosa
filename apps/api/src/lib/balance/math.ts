// The balance's arithmetic (#270), pure so it can be tested to the forint.
// Amounts are whole cents (integers) so sums never drift by a rounding.

export type Cents = number;

/** Money in or out after some moment, per currency. */
export type Movement = {
	/** Positive: in; negative: out. */
	cents: Cents;
	currency: string;
};

/** A rate table: how many units of `home` one unit of each currency is. */
export type Rates = (currency: string) => number | null;

export const toCents = (amount: string | number): Cents =>
	Math.round(Number(amount) * 100);

export const fromCents = (cents: Cents): string => {
	const sign = cents < 0 ? "-" : "";
	const abs = Math.abs(Math.round(cents));
	return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
};

/** A movement in the home currency; null when there is no rate for it. */
export function convert(
	cents: Cents,
	currency: string,
	home: string,
	rate: Rates,
): Cents | null {
	if (currency === home) return cents;
	const r = rate(currency);
	return r === null ? null : Math.round(cents * r);
}

/**
 * The live balance: the anchor, plus everything that moved since it, in the
 * anchor's currency. A movement in a currency with no rate is left out and
 * reported, so the screen can say the total is partial.
 */
export function liveFrom(
	anchor: { cents: Cents; currency: string },
	since: Movement[],
	rate: Rates,
): { cents: Cents; partial: boolean } {
	let cents = anchor.cents;
	let partial = false;
	for (const m of since) {
		const c = convert(m.cents, m.currency, anchor.currency, rate);
		if (c === null) partial = true;
		else cents += c;
	}
	return { cents, partial };
}

export type Walkable = {
	id: string;
	occurredAt: Date;
	cents: Cents;
	currency: string;
	/** Cash never touched the account. */
	cash: boolean;
};

/** The feed's order, which the running balance must walk in too. */
export const newestFirst = (
	a: { occurredAt: Date; cents: Cents; id: string },
	b: { occurredAt: Date; cents: Cents; id: string },
) =>
	b.occurredAt.getTime() - a.occurredAt.getTime() ||
	// The same moment: money out sits above the money in it followed.
	a.cents - b.cents ||
	a.id.localeCompare(b.id);

/**
 * The balance right after each movement, walking back from a known balance at
 * `at` (newest first). `after` is null for cash, which is shown in the feed
 * but never moved the account.
 */
export function runningBalance(
	known: { cents: Cents; currency: string },
	items: Walkable[],
	rate: Rates,
): Map<string, Cents | null> {
	const out = new Map<string, Cents | null>();
	const sorted = [...items].sort(newestFirst);
	let running = known.cents;
	for (const item of sorted) {
		if (item.cash) {
			out.set(item.id, null);
			continue;
		}
		out.set(item.id, running);
		const c = convert(item.cents, item.currency, known.currency, rate);
		if (c !== null) running -= c;
	}
	return out;
}

/** Whole days from `from` up to and including `to`'s day, at least 1. */
export function daysUntil(from: string, to: string): number {
	const a = Date.parse(`${from}T00:00:00Z`);
	const b = Date.parse(`${to}T00:00:00Z`);
	return Math.max(1, Math.round((b - a) / 86_400_000));
}

/**
 * Safe to spend per day until payday: the balance, minus bills still due
 * before it, minus what saving goals set aside for these days, spread over
 * the days left. Can go below zero, which the screen says gently.
 */
export function safePerDay(input: {
	balance: Cents;
	bills: Cents;
	saving: Cents;
	days: number;
}): { left: Cents; perDay: Cents } {
	const left = input.balance - input.bills - input.saving;
	const days = Math.max(1, input.days);
	// Round down to the forint: never promise more than there is.
	const perDay = Math.floor(left / days / 100) * 100;
	return { left, perDay };
}
