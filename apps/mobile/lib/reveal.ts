import type { DaySelection } from "./week";

// The score's reveal (#105): the number counts up once for each reviewed day,
// the first time that day is seen on the Yesterday view. Which day was last
// revealed is kept on the phone, so closing and reopening the app does not
// play it again. The rule is here, free of React Native, so the tests run it.

/** The secure-store key: one per user, holding the last revealed date. */
export function revealStoreKey(userId: string): string {
	return `score-reveal.${userId}`;
}

export type RevealMoment = {
	/** What the hero is showing: Yesterday, Today or an older day. */
	selection: DaySelection;
	/** The reviewed day, "YYYY-MM-DD". */
	date: string;
	/**
	 * The date this phone last revealed. `null`: none yet. `undefined`: the
	 * phone has not been asked yet, so nothing can be decided.
	 */
	revealed: string | null | undefined;
	/** Today is the screen in front, with nothing over it. */
	inFront: boolean;
};

/**
 * Whether the count-up plays now. Only on the Yesterday view, only for a day
 * not revealed before, and only while it can be seen. Once a day has played
 * it is the revealed one, so going between the days never plays it again.
 */
export function revealDue(moment: RevealMoment): boolean {
	return (
		moment.selection === "Yesterday" &&
		moment.inFront &&
		moment.revealed !== undefined &&
		moment.revealed !== moment.date
	);
}
