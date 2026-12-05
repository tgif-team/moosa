import type { Transaction } from "@moosa/shared";
import { shiftDay } from "../../src/lib/patterns/similar";
import type { DetectedPattern } from "../../src/lib/patterns/types";
import type { RawWindow } from "../../src/lib/review/load";

let n = 0;
/** `days` weekly evidence days back from 1 December, one purchase each. */
export const evidenceOf = (
	category: string,
	days: number,
): DetectedPattern["evidence"] =>
	Array.from({ length: days }, (_, i) => {
		const date = shiftDay("2026-12-01", -7 * i);
		return {
			date,
			transactions: [
				{
					id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
					money: { amount: "3900", currency: "HUF" },
					merchantRaw: "SECRET BANK STRING 4411",
					merchantName: "Secret Burger",
					category,
					occurredAt: `${date}T16:20:00.000Z`,
					source: "bank",
				},
			],
		};
	});

/**
 * Every case day, oldest first (#204): the evidence days as happened, and the
 * rest of `of` as weekly misses before the oldest of them.
 */
export const occasionsOf = (
	evidence: DetectedPattern["evidence"],
	of: number,
): DetectedPattern["occasions"] => {
	const hits = evidence.map((e) => e.date).sort();
	const oldest = hits[0] ?? "2026-12-01";
	const misses = Array.from({ length: Math.max(0, of - hits.length) }, (_, i) =>
		shiftDay(oldest, -7 * (i + 1)),
	);
	return [
		...misses.map((date) => ({ date, happened: false })),
		...hits.map((date) => ({ date, happened: true })),
	].sort((a, b) => a.date.localeCompare(b.date));
};

export const found = (over: Partial<DetectedPattern> = {}): DetectedPattern => {
	const evidence =
		over.evidence ??
		evidenceOf(over.category ?? "fast_food", over.matched ?? 4);
	return {
		key: "long_weekday:tue:fast_food",
		situation: {
			kind: "long_weekday",
			weekday: "tue",
			timeOfDay: null,
			label: "long Tuesdays",
		},
		category: "fast_food",
		matched: 4,
		of: 5,
		typicalTime: "17:20",
		evidence,
		occasions: occasionsOf(evidence, over.of ?? 5),
		usualCost: { amount: "3900", currency: "HUF" },
		weeklyCost: { amount: "3874.5", currency: "HUF" },
		coveredDays: 42,
		...over,
	};
};

/** The purchases behind some patterns, as the database would return them. */
export const purchasesOf = (patterns: DetectedPattern[]): Transaction[] =>
	patterns.flatMap((p) => p.evidence.flatMap((e) => e.transactions));

export const emptyRaw = (): RawWindow => ({
	transactions: [],
	events: [],
	workouts: [],
	goals: [],
	reflections: [],
});
