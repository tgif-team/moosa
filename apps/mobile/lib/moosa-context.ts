import { router, useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";

// What Moosa is told you were looking at when you opened it (#236). Each
// screen names itself while it is focused; the Moosa button reads the newest
// one and opens the sheet with it. Coming back to a screen focuses it again,
// so the context always follows what is on screen.

import type { MoosaViewing } from "./moosa-viewing";

export type { MoosaScreen, MoosaViewing } from "./moosa-viewing";
export { viewingFrom } from "./moosa-viewing";

let current: MoosaViewing | null = null;
const listeners = new Set<() => void>();

export function currentViewing(): MoosaViewing | null {
	return current;
}

function setCurrent(next: MoosaViewing | null) {
	if (JSON.stringify(next) === JSON.stringify(current)) return;
	current = next;
	for (const l of listeners) l();
}

/** The context on screen, re-rendering when it changes (the dock's line). */
export function useCurrentViewing(): MoosaViewing | null {
	return useSyncExternalStore(
		(l) => {
			listeners.add(l);
			return () => listeners.delete(l);
		},
		() => current,
	);
}

/** While this screen is focused, Moosa opens knowing it. */
export function useMoosaContext(viewing: MoosaViewing | null) {
	const key = viewing ? JSON.stringify(viewing) : "";
	useFocusEffect(
		useCallback(() => {
			setCurrent(key ? (JSON.parse(key) as MoosaViewing) : null);
		}, [key]),
	);
}

/**
 * Open Moosa, about `viewing` or else about whatever is on screen now.
 * `fresh` always starts a new conversation (#263); otherwise Moosa picks up
 * the latest one when it is recent and about the same thing.
 */
export function openMoosa(
	viewing?: MoosaViewing | null,
	text?: string,
	fresh = false,
	send = false,
) {
	const about = viewing === undefined ? current : viewing;
	const params: Record<string, string> = {};
	if (about) params.about = JSON.stringify(about);
	if (text) params.text = text;
	if (fresh) params.fresh = "1";
	if (send && text) params.send = "1";
	router.push({ pathname: "/moosa", params });
}
