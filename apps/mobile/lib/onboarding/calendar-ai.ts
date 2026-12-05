/**
 * The calendar step's AI choice (#65, Péter 5 Dec): connecting a calendar
 * asks, as an active choice, whether Moosa's AI may read the event titles.
 * The answer is saved as the user's `aiUsesCalendar` setting and can be
 * changed later in Settings.
 */
export type CalendarAiChoice = "ai" | "plain";

export const calendarAiCopy = {
	connectWithAi: "Connect and let Moosa understand my days",
	benefit: "Birthdays, trips and other special days won't count against you.",
	connectPlain: "Connect without AI",
} as const;

/** The setting each choice saves. */
export function calendarAiSetting(choice: CalendarAiChoice): {
	aiUsesCalendar: boolean;
} {
	return { aiUsesCalendar: choice === "ai" };
}
