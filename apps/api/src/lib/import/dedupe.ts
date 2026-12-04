// Same amount, currency and merchant at the same minute is the same purchase.
// When either side only has a date, the same day is enough.
import { cleanMerchant } from "../notification";
import { type Candidate, merchantKey, tidyMerchant } from "./normalise";
import { localDay } from "./values";

export type Existing = {
	amount: string;
	currency: string;
	merchantRaw: string;
	merchantName: string | null;
	occurredAt: Date;
	dateOnly: boolean;
};

type Slot = { minute: number | null };

const toCents = (amount: string) => Math.round(Math.abs(Number(amount)) * 100);
const minuteOf = (d: Date) => Math.floor(d.getTime() / 60_000);

function keyOf(cents: number, currency: string, merchant: string, day: string) {
	return `${cents}|${currency}|${merchant}|${day}`;
}

/** Splits candidates into new ones and duplicates (of stored rows or of each other). */
export function dedupe(candidates: Candidate[], existing: Existing[]) {
	const seen = new Map<string, Slot[]>();
	const remember = (key: string, slot: Slot) =>
		seen.set(key, [...(seen.get(key) ?? []), slot]);
	const clashes = (key: string, slot: Slot) =>
		(seen.get(key) ?? []).some(
			(s) =>
				s.minute === null || slot.minute === null || s.minute === slot.minute,
		);

	for (const e of existing) {
		const merchantName =
			e.merchantName ??
			cleanMerchant(e.merchantRaw).merchantName ??
			tidyMerchant(e.merchantRaw);
		const key = keyOf(
			toCents(e.amount),
			e.currency,
			merchantKey({ merchantName, merchantRaw: e.merchantRaw }),
			localDay(e.occurredAt),
		);
		remember(key, { minute: e.dateOnly ? null : minuteOf(e.occurredAt) });
	}

	const fresh: Candidate[] = [];
	let duplicates = 0;
	for (const c of candidates) {
		const key = keyOf(c.cents, c.currency, merchantKey(c), c.day);
		const slot = { minute: c.dateOnly ? null : minuteOf(c.occurredAt) };
		if (clashes(key, slot)) {
			duplicates++;
			continue;
		}
		remember(key, slot);
		fresh.push(c);
	}
	return { fresh, duplicates };
}
