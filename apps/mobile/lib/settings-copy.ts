/**
 * Wording on the Settings screen. Checked against the server: with the
 * switch off, the habits, the daily insight and the Pause question use rule
 * wording and the AI gets nothing about the user's purchases
 * (apps/api/src/lib/settings.ts and its callers). Voice: docs/DESIGN.md.
 */
export const settingsCopy = {
	title: "Settings",
	privacySection: "Privacy",
	aiSwitch: "Let the AI read your purchase details",
	aiWhat:
		"When this is on, an AI (Mistral) reads your purchases to spot your habits and word your insights and Pause questions.",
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
