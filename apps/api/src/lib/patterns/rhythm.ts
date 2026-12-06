/**
 * The rhythm of a pattern (#272): which shop it happens at, how many times in
 * a row it happened, and when it is due next. Read from what the detector
 * already stored (evidence and occasions), so no detector rerun is needed.
 * Pure.
 */

import type {
	PatternEvidenceDay,
	PatternOccasion,
	PatternSituation,
} from "@moosa/shared";

/** One shop on at least this share of the matched days makes it a shop pattern. */
export const SHOP_SHARE = 0.8;
export const MIN_SHOP_DAYS = 3;

/**
 * The shop the pattern happens at, when one shop makes nearly all of it
 * ("Burger King"); null when it spreads over several.
 */
export function shopOf(
	evidence: readonly Pick<PatternEvidenceDay, "transactions">[],
): string | null {
	const days = new Map<string, number>();
	for (const day of evidence) {
		const names = new Set(
			day.transactions
				.map((t) => t.merchantName?.trim())
				.filter((n): n is string => !!n),
		);
		for (const name of names) days.set(name, (days.get(name) ?? 0) + 1);
	}
	const [best] = [...days].sort(
		(a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
	);
	if (!best || evidence.length === 0) return null;
	const [name, count] = best;
	return count >= MIN_SHOP_DAYS && count / evidence.length >= SHOP_SHARE
		? name
		: null;
}

/** Occasions in a row, counted back from the latest one (oldest first in). */
export function streakOf(
	occasions: readonly PatternOccasion[] | undefined,
): number {
	if (!occasions?.length) return 0;
	let n = 0;
	for (let i = occasions.length - 1; i >= 0; i--) {
		if (!occasions[i]?.happened) break;
		n++;
	}
	return n;
}

/** "weeks" for a weekday pattern, else "times". */
export function streakUnit(
	situation: Pick<PatternSituation, "weekday">,
): "weeks" | "times" {
	return situation.weekday ? "weeks" : "times";
}

export type PatternWindow = {
	weekday: NonNullable<PatternSituation["weekday"]>;
	/** Local "HH:MM", when it usually happens. */
	time: string;
};

/**
 * When the pattern is due again: only weekday patterns with a real typical
 * time have one. Calendar-led ones (long days, deadlines) are planned from
 * the calendar instead (`moosa/plan.ts`).
 */
export function windowOf(
	situation: Pick<PatternSituation, "weekday">,
	typicalTime: string | null,
): PatternWindow | null {
	if (!situation.weekday || !typicalTime) return null;
	return { weekday: situation.weekday, time: typicalTime };
}
