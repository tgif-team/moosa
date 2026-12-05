/**
 * Wording on the Settings screen. Checked against the server: with the
 * purchases switch off, the habits, the daily insight, the Pause question
 * and goal matching use rules and the AI gets none of the user's purchases
 * or notes for them (nudges are the exception, see aiSwitchNote); with the
 * calendar switch off, special days come from a keyword
 * list and no event title goes to the AI (apps/api/src/lib/settings.ts and
 * its callers). Voice: docs/DESIGN.md.
 */
export const settingsCopy = {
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
} as const;

/**
 * What the switch means right now, in plain words. Nudges don't follow the
 * switch (apps/api/src/lib/moosa/nudge.ts, speak.ts): the decision model and
 * Mistral get today's spending, hours since the last food purchase and the
 * usual category in this situation, and after a nudge the next purchase's
 * shop name and category. The note says so instead of "the AI doesn't see
 * your purchases".
 */
export function aiSwitchNote(on: boolean): string {
	return on
		? "If you turn it off, your habits, insights and Pause questions use simple rules and get plainer. Nudges still use the AI with your day's spending and usual spending categories, never shop names."
		: "It's off: your habits, insights and Pause questions use simple rules, without the AI. Nudges still use the AI with your day's spending and usual spending categories, never shop names.";
}

/** What the calendar switch means right now (approved wording for off, #65). */
export function calendarSwitchNote(on: boolean): string {
	return on
		? "If you turn it off, Moosa spots special days from a short word list instead."
		: "It's off: Moosa spots special days from a short word list instead.";
}
