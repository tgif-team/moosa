// What Moosa is told you were looking at (#236), with no app imports so the
// tests can load it. The hooks that set and read it are in moosa-context.

export type MoosaScreen =
	| "today"
	| "money"
	| "goals"
	| "days"
	| "purchase"
	| "pauses"
	| "week"
	| "day";

export type MoosaViewing = {
	screen: MoosaScreen;
	/** The chip the user sees: "This week", "Lidl · 3 450 Ft". */
	label: string;
	transactionId?: string;
	/** YYYY-MM-DD, for a day. */
	date?: string;
};

const SCREENS: readonly string[] = [
	"today",
	"money",
	"goals",
	"days",
	"purchase",
	"pauses",
	"week",
	"day",
];

/** The `about` route param back to a context; anything malformed is none. */
export function viewingFrom(param: string | string[] | undefined) {
	if (typeof param !== "string") return null;
	try {
		const v = JSON.parse(param) as Partial<MoosaViewing>;
		if (
			typeof v.screen !== "string" ||
			!SCREENS.includes(v.screen) ||
			typeof v.label !== "string" ||
			!v.label.trim()
		)
			return null;
		return {
			screen: v.screen as MoosaScreen,
			label: v.label.trim().slice(0, 80),
			...(typeof v.transactionId === "string" && {
				transactionId: v.transactionId,
			}),
			...(typeof v.date === "string" &&
				/^\d{4}-\d{2}-\d{2}$/.test(v.date) && { date: v.date }),
		};
	} catch {
		return null;
	}
}
