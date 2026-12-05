import {
	ACTIVITY_LIMITS,
	type BankConnection,
	LEFT_OVER_OPTIONS,
	type LeftOver,
	TYPICAL_SPENDING_OPTIONS,
	type TypicalSpending,
} from "@moosa/shared";

// Pure copy helpers for the Settings hub (#73): what each row and the avatar say.

/** First letters of the first and last word of the name, else the email's. */
export function initials(
	name: string | null | undefined,
	email: string | null | undefined,
): string {
	const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
	const first = words[0];
	const last = words.at(-1);
	if (first && last) {
		const letters =
			words.length === 1 ? first.charAt(0) : first.charAt(0) + last.charAt(0);
		return letters.toLocaleUpperCase();
	}
	const mail = (email ?? "").trim().charAt(0);
	return mail ? mail.toLocaleUpperCase() : "?";
}

/** The goals row's status. */
export function goalsDetail(count: number): string {
	if (count <= 0) return "No goals yet";
	return count === 1 ? "1 goal" : `${count} goals`;
}

/** Moosa keeps at least one goal. */
export function canDeleteGoal(count: number): boolean {
	return count > 1;
}

/** The usual month row's status: both answers, one, or none. */
export function usualMonthDetail(
	spending: TypicalSpending | null,
	leftOver: LeftOver | null,
): string {
	const a = TYPICAL_SPENDING_OPTIONS.find((o) => o.key === spending)?.label;
	const b = LEFT_OVER_OPTIONS.find((o) => o.key === leftOver)?.label;
	if (a && b) return `${a}, ${b.toLocaleLowerCase()}`;
	return a ?? b ?? "Not answered";
}

/** The activities row's status. */
export function activitiesDetail(
	chips: readonly string[],
	note: string,
): string {
	if (chips.length > 2)
		return `${chips.slice(0, 2).join(", ")} and ${chips.length - 2} more`;
	if (chips.length > 0) return chips.join(", ");
	return note.trim() ? "Your own words" : "Not answered";
}

type ConnectionInput = {
	bank: readonly BankConnection[] | null;
	calendars: number;
	pause: boolean;
};

/** How many of the connection kinds are on. */
export function connectedCount(input: ConnectionInput): number {
	return (
		(input.bank?.some((c) => c.status === "active") ? 1 : 0) +
		(input.calendars > 0 ? 1 : 0) +
		(input.pause ? 1 : 0)
	);
}

/** The connections row's status: "1 of 3 connected". */
export function connectionsDetail(input: ConnectionInput): string {
	const total = input.bank === null ? 2 : 3;
	return `${connectedCount(input)} of ${total} connected`;
}

/**
 * "Add your own" in What you do: the words become a picked chip at the end
 * of the list. Blank or already there changes nothing; too long or a full
 * list says why and keeps the list as it was.
 */
export function addOwnChip(
	chips: readonly string[],
	text: string,
): { chips: string[]; error: string | null } {
	const words = text.trim().replace(/\s+/g, " ");
	const kept = [...chips];
	if (!words) return { chips: kept, error: null };
	const lower = words.toLowerCase();
	if (kept.some((c) => c.toLowerCase() === lower))
		return { chips: kept, error: null };
	if (words.length > ACTIVITY_LIMITS.maxChipLength)
		return {
			chips: kept,
			error: `Keep it to ${ACTIVITY_LIMITS.maxChipLength} characters or fewer.`,
		};
	if (kept.length >= ACTIVITY_LIMITS.maxChips)
		return {
			chips: kept,
			error: `You can pick up to ${ACTIVITY_LIMITS.maxChips}. Take one off first.`,
		};
	return { chips: [...kept, words], error: null };
}
