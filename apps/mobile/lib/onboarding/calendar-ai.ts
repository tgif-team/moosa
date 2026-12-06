/**
 * The calendar AI choice (#65, Péter 5 Dec): Settings asks, when connecting
 * a calendar, whether Moosa's AI may read the event titles. Onboarding does
 * not ask. It saves `aiUsesCalendar` ON before connecting ("Use my calendar
 * app" / "Add a calendar link"), and the user turns it off in Settings.
 */
export type CalendarAiChoice = "ai" | "plain";

export const calendarAiCopy = {
	connectWithAi: "Connect and let Moosa understand my days",
	benefit: "Birthdays, trips and other special days won't count against you.",
	connectPlain: "Connect without AI",
} as const;

/**
 * Above the choice when it is asked outside onboarding, in Settings →
 * Connections (#92). The approved calendar wording in docs/CONSENT.md.
 */
export const calendarAiExplain =
	"If you let Moosa understand your days, an AI (Mistral) reads your event titles to spot birthdays, trips and other special days. You can turn this off in Settings.";

/**
 * Settings → Connections asks the choice when the first calendar is
 * connected: with none connected the stored setting may be the default, never
 * picked. Adding a second calendar keeps the choice already made.
 */
export function asksCalendarAi(connected: number): boolean {
	return connected === 0;
}

/** Whether the AI reads event titles right now, for the calendar sheet. */
export function calendarAiState(on: boolean): string {
	return on
		? "An AI (Mistral) reads your event titles to spot birthdays, trips and other special days."
		: "No AI reads your event titles. Moosa spots special days from a short word list.";
}

/** The setting each choice saves. */
export function calendarAiSetting(choice: CalendarAiChoice): {
	aiUsesCalendar: boolean;
} {
	return { aiUsesCalendar: choice === "ai" };
}
