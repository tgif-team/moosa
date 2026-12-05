import type { ContributorKey } from "@moosa/shared";
import { contributorLabel } from "@/lib/display";

/**
 * Today's loop (#101): every line the new Today says, written once, in
 * Moosa's voice (docs/DESIGN.md, Voice). The day card (#107) and the
 * breakdown (#106) import these instead of writing their own.
 *
 * "Pull" is information, never a verdict. Being honest is never punished,
 * and never rewarded with points (docs/SCORE.md).
 *
 * #110 fills in the rest of this file (the day card's lines). This first
 * part is the breakdown's, for #106.
 */

/** Which way the contributor moved the day most: below or above a typical day. */
export type PullDirection = "down" | "up";

/** The breakdown's tags, on the one contributor that moved the day most. */
export const breakdownTags: Record<PullDirection, string> = {
	down: "biggest pull",
	up: "carried it",
};

/** One line under the breakdown or on the day card: what moved the day most. */
export function pullLine(
	key: ContributorKey,
	direction: PullDirection,
): string {
	const label = contributorLabel(key);
	return direction === "down"
		? `${label} pulled it down most`
		: `${label} carried it`;
}

/** The panel's line about how much a contributor counts, from its applied weight (0–1). */
export function weightLine(weight: number): string {
	return `Counts for ${Math.round(weight * 100)}% of the score`;
}

export const breakdownCopy = {
	/** A contributor with no data that day: said instead of a number. */
	notCounted: "not counted",
	/** Panel: the heading over the purchases behind a contributor. */
	purchases: "Purchases behind it",
	/** Panel: when no single purchase is behind it (e.g. day fit). */
	noPurchases: "No single purchase is behind this one.",
} as const;
