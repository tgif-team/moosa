import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";

// What Moosa is told you were looking at when you opened it (#236). Each
// screen names itself while it is focused; the Moosa button reads the newest
// one and opens the sheet with it. Coming back to a screen focuses it again,
// so the context always follows what is on screen.

import type { MoosaViewing } from "./moosa-viewing";

export type { MoosaScreen, MoosaViewing } from "./moosa-viewing";
export { viewingFrom } from "./moosa-viewing";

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
