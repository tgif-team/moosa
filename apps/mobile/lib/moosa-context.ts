import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";

// What Moosa is told you were looking at when you opened it (#236). Each
// screen names itself while it is focused; the Moosa button reads the newest
// one and opens the sheet with it. Coming back to a screen focuses it again,
// so the context always follows what is on screen.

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

let current: MoosaViewing | null = null;

export function currentViewing(): MoosaViewing | null {
	return current;
}

/** While this screen is focused, Moosa opens knowing it. */
export function useMoosaContext(viewing: MoosaViewing | null) {
	const key = viewing ? JSON.stringify(viewing) : "";
	useFocusEffect(
		useCallback(() => {
			current = key ? (JSON.parse(key) as MoosaViewing) : null;
		}, [key]),
	);
}

/** Open Moosa, about `viewing` or else about whatever is on screen now. */
export function openMoosa(viewing?: MoosaViewing | null, text?: string) {
	const about = viewing === undefined ? current : viewing;
	const params: Record<string, string> = {};
	if (about) params.about = JSON.stringify(about);
	if (text) params.text = text;
	router.push({ pathname: "/moosa", params });
}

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
