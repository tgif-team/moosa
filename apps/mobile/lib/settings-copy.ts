/**
 * Wording on the Settings screen. Checked against the server: with the
 * purchases switch off, the habits, the daily insight, the Pause question
 * and goal matching use rules and the AI gets nothing about the user's
 * purchases; with the calendar switch off, special days come from a keyword
 * list and no event title goes to the AI (apps/api/src/lib/settings.ts and
 * its callers). Voice: docs/DESIGN.md.
 */
export const settingsCopy = {
	title: "Settings",
	privacySection: "Privacy",
	aiSwitch: "Let the AI read your purchase details",
	aiWhat:
		"When this is on, an AI (Mistral) reads your purchases and the notes you write to spot your habits, match them to your goals, and word your insights and Pause questions.",
	calendarSwitch: "Let the AI read your calendar",
	calendarWhat:
		"When this is on, an AI (Mistral) reads your calendar event titles to spot birthdays, trips and other special days, so they don't count against you.",
	loadFailed:
		"Moosa couldn't load your settings. Check your connection and try again.",
	saveFailed: "That didn't save. Check your connection and try again.",
	open: "Settings",
} as const;

/** What the switch means right now, in plain words. */
export function aiSwitchNote(on: boolean): string {
	return on
		? "If you turn it off, the AI won't see your purchases. Moosa then uses simple rules, so your habits, insights and Pause questions get plainer."
		: "It's off: the AI doesn't see your purchases. Moosa uses simple rules, so your habits, insights and Pause questions are plainer.";
}

/** What the calendar switch means right now (approved wording for off, #65). */
export function calendarSwitchNote(on: boolean): string {
	return on
		? "If you turn it off, Moosa spots special days from a short word list instead."
		: "It's off: Moosa spots special days from a short word list instead.";
}
