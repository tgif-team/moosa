import type {
	AskAbout,
	ContributorKey,
	PurchaseContextKind,
	TimelineItem,
} from "@moosa/shared";
import { contributorLabel, ROOM_TODAY, subjectWords } from "@/lib/display";
import { contextCopy } from "@/lib/purchase-context-copy";

/**
 * Today's loop (#101): every line the new Today says, written once, in
 * Moosa's voice (docs/DESIGN.md, Voice). The day card (#107) and the
 * breakdown (#106) import these instead of writing their own.
 *
 * "Pull" is information, never a verdict. Being honest is never punished,
 * and never rewarded with points (docs/SCORE.md).
 *
 * The first part is the breakdown's (#106); the rest is the day card's
 * (#107): why Moosa asks, the line after an answer, the day's score, the
 * end of the run and the small labels.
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

/** Which day the card is about. Today's score can still move, so it says "so far". */
export type DayWord = "yesterday" | "today";

/**
 * Why Moosa asks about a purchase, as the server says it. Typed from
 * `AskAbout["reason"]`, so it also fits `reasons` once #102 adds it.
 */
export type AskReason = AskAbout["reason"];

/** Every reason a purchase is asked about: `reasons` when the server sends it, else `reason`. */
export function askReasonsOf(ask: {
	reason: AskReason;
	reasons?: readonly AskReason[];
}): readonly AskReason[] {
	return ask.reasons?.length ? ask.reasons : [ask.reason];
}

/**
 * One line on why Moosa asks, in words, never points: "Late at night",
 * "Outside your coffee limit", or both, late night first. `goalSubject`
 * is the limit goal's subject when the phone knows which goal it was, in
 * the app's own words for it (`subjectWords`: "delivery" is "food
 * delivery", as in the goal's title); without one the line says
 * "Outside one of your goals".
 */
export function askReasonLine(
	reasons: AskReason | readonly AskReason[],
	goalSubject?: string | null,
): string {
	const list: readonly AskReason[] =
		typeof reasons === "string" ? [reasons] : reasons;
	const subject = goalSubject?.trim();
	const offGoal = subject
		? `outside your ${subjectWords(subject)} limit`
		: "outside one of your goals";
	const parts: string[] = [];
	if (list.includes("late_night")) parts.push("late at night");
	if (list.includes("off_goal")) parts.push(offGoal);
	const line = parts.join(", ");
	return line.charAt(0).toUpperCase() + line.slice(1);
}

/** What each answer counts as, in the one shared form "Counted as …". */
const COUNTED_AS: Record<PurchaseContextKind, string> = {
	planned: "planned",
	needed: "needed",
	rough_day: "a rough day",
	treat: "a treat",
	impulse: "it was",
};

/**
 * The line after an answer. One form for all five, so no answer gets
 * warmer words than another, and none mentions points (docs/SCORE.md:
 * being honest is never punished, and never rewarded with points).
 */
export function answerLine(kind: PurchaseContextKind): string {
	return `Counted as ${COUNTED_AS[kind]}.`;
}

const ANSWER_TAG: Record<PurchaseContextKind, string> = {
	planned: "planned",
	needed: "needed",
	rough_day: "rough day",
	treat: "treat",
	impulse: "wanted it",
};

export function answerTag(kind: PurchaseContextKind): string {
	return ANSWER_TAG[kind];
}

export function rowTag(
	item: Pick<TimelineItem, "fixedCost" | "category" | "contextKind">,
	goal: string | undefined,
): { label: string; variant: "soft" | "solid" } | null {
	if (item.fixedCost)
		return {
			label:
				item.category === "saved"
					? "saved"
					: item.category === "transfer"
						? "not spending"
						: "fixed cost",
			variant: "soft",
		};
	if (item.contextKind)
		return { label: answerTag(item.contextKind), variant: "soft" };
	if (goal) return { label: goal, variant: "solid" };
	return null;
}

/** The day's score after an answer: "Yesterday is 37.", "Today is 37 so far." */
export function dayScoreLine(day: DayWord, score: number): string {
	const value = Math.round(score);
	return day === "yesterday"
		? `Yesterday is ${value}.`
		: `Today is ${value} so far.`;
}

/**
 * The end of the run, once the last asked purchase is answered. Today's
 * line promises nothing final: a new purchase can reopen the day.
 */
export function runEndLine(day: DayWord): string {
	return day === "yesterday"
		? "Yesterday is settled."
		: "Nothing left to ask for now.";
}

/**
 * The day card's small labels. The caption and the note prompt already
 * live in purchase-context-copy.ts (#65), so they are reused, not copied.
 */
export const dayCardCopy = {
	/** Over the purchase being asked about. */
	caption: contextCopy.cardTitle,
	/** Opens the note field. */
	addWords: contextCopy.notePlaceholder,
	/** Beside today's room at the end of the run. */
	roomToday: ROOM_TODAY,
	wordsPlaceholder: "Or in your words, e.g. birthday dinner",
	/** While Moosa reads words given without a chip. */
	reading: "Reading your words…",
	wordsKept: "Your words are saved",
} as const;

/** #235: over the chips while Moosa's guess is the one chosen. */
export function guessLine(why?: "hard_day" | "usual"): string {
	if (why === "hard_day") return "Moosa's guess: your day looked full";
	if (why === "usual") return "Moosa's guess: what you usually say";
	return "Moosa's guess";
}

/** #235: an answer Moosa filed from words given without a chip. */
export const fromWordsLine = (label: string) => `${label}, from your words`;
