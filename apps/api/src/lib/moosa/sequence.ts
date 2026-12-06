/**
 * The notification sequence (#272, docs/NOTIFICATIONS.md): what may reach
 * the phone and when. Pure; every time is Budapest local.
 *
 * - At most MAX_NUDGES_PER_DAY nudges a day, plus one evening line.
 * - Nothing in quiet hours, 22:00 to 08:00.
 * - At least MIN_GAP_MIN between any two notifications.
 * - The earlier candidate wins a clash; the evening line yields to nudges.
 */

import { localDay, localMinutes } from "../patterns/similar";
import { MAX_NUDGES_PER_DAY } from "./rules";

export const QUIET_FROM_MIN = 22 * 60;
export const QUIET_UNTIL_MIN = 8 * 60;
export const MIN_GAP_MIN = 3 * 60;
export const EVENING_AT = "21:00";
export const MAX_EVENING_PER_DAY = 1;

export type Candidate = {
	id: string;
	kind: "nudge" | "evening";
	fireAt: Date;
};

export function inQuietHours(at: Date): boolean {
	const m = localMinutes(at);
	return m >= QUIET_FROM_MIN || m < QUIET_UNTIL_MIN;
}

/**
 * Keeps the candidates the sequence allows, oldest first. `sent` are the
 * ones already delivered (they count toward the day and the gap) and are not
 * returned.
 */
export function applySequence<T extends Candidate>(
	candidates: readonly T[],
	sent: readonly Candidate[] = [],
): T[] {
	const order = (a: Candidate, b: Candidate) =>
		a.fireAt.getTime() - b.fireAt.getTime() ||
		(a.kind === b.kind
			? a.id.localeCompare(b.id)
			: a.kind === "nudge"
				? -1
				: 1);
	const kept: Candidate[] = [...sent].sort(order);
	const out: T[] = [];
	// Nudges first, so an evening line never pushes a nudge out.
	const queue = [...candidates].sort(
		(a, b) =>
			Number(a.kind === "evening") - Number(b.kind === "evening") ||
			order(a, b),
	);
	for (const c of queue) {
		if (inQuietHours(c.fireAt)) continue;
		const day = localDay(c.fireAt);
		const sameDay = kept.filter((k) => localDay(k.fireAt) === day);
		const cap = c.kind === "nudge" ? MAX_NUDGES_PER_DAY : MAX_EVENING_PER_DAY;
		if (sameDay.filter((k) => k.kind === c.kind).length >= cap) continue;
		const tooClose = kept.some(
			(k) =>
				Math.abs(k.fireAt.getTime() - c.fireAt.getTime()) <
				MIN_GAP_MIN * 60_000,
		);
		if (tooClose) continue;
		kept.push(c);
		out.push(c);
	}
	return out.sort(order);
}
