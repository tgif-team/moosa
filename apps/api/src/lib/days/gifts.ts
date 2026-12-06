/**
 * What each connection gave Moosa (#239), in one plain line each, so a
 * connected source never feels like data taken for nothing. Pure.
 */

import type { Pattern, SourceGift } from "@moosa/shared";
import { LEARNING_DAYS } from "../patterns/detect";

export type SourceCounts = {
	source: SourceGift["source"];
	items: number;
	from: string | null;
	to: string | null;
	/** Days of history Moosa can compare (purchases on record, up to 6 weeks). */
	historyDays: number;
};

const plural = (n: number, one: string, many = `${one}s`) =>
	`${n} ${n === 1 ? one : many}`;

const NOUN: Record<SourceGift["source"], string> = {
	calendar: "event",
	workouts: "workout",
	bank: "purchase",
	statement: "purchase",
};

function found(patterns: number, comparisons: number): string | null {
	const parts = [
		patterns ? plural(patterns, "pattern") : null,
		comparisons ? plural(comparisons, "comparison") : null,
	].filter(Boolean);
	return parts.length ? parts.join(" and ") : null;
}

export function giftLine(
	c: SourceCounts,
	patterns: number,
	comparisons: number,
	learning: boolean,
): string {
	const what = found(patterns, comparisons);
	if (!c.items)
		return c.source === "workouts"
			? "No training days yet. With a gym membership, tap Trained today on Today after a session."
			: "Nothing from it yet.";
	const have = plural(c.items, NOUN[c.source]);
	if (what) return `${have}. Moosa found ${what} with it.`;
	if (learning || c.historyDays < LEARNING_DAYS) {
		const left = Math.max(1, LEARNING_DAYS - c.historyDays);
		return `${have}. Moosa needs about ${plural(left, "more day")} of purchases before it can compare your days.`;
	}
	return c.source === "calendar"
		? `${have}. Nothing stood out yet: your money looks the same on busy and free days so far.`
		: `${have}. Nothing stood out with it yet.`;
}

/** Which patterns each source helped find. */
export function patternsFrom(
	source: SourceGift["source"],
	patterns: Pattern[],
): Pattern[] {
	if (source === "calendar" || source === "workouts")
		return patterns.filter((p) => p.uses.includes(source));
	const tx = source === "bank" ? "bank" : "import";
	return patterns.filter((p) =>
		p.evidence.some((d) => d.transactions.some((t) => t.source === tx)),
	);
}

export function sourceGifts(input: {
	counts: SourceCounts[];
	patterns: Pattern[];
	comparisons: number;
	learning: boolean;
	title: (p: Pattern) => string;
}): SourceGift[] {
	return input.counts.map((c) => {
		const mine = patternsFrom(c.source, input.patterns);
		const comparisons = c.source === "calendar" ? input.comparisons : 0;
		return {
			source: c.source,
			items: c.items,
			from: c.from,
			to: c.to,
			patterns: mine.map((p) => ({ id: p.id, title: input.title(p) })),
			comparisons,
			line: giftLine(c, mine.length, comparisons, input.learning),
		};
	});
}
