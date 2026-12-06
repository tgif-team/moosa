/**
 * The user's patterns together with the data behind today, for the heads-ups.
 * Detection runs as on the Patterns screen, but with the model's wording
 * switched off: a tick every 15 minutes must cost no model calls, and the
 * heads-up words its own text.
 */

import type { Pattern } from "@moosa/shared";
import { fetchCalendar } from "../calendar/fetch";
import { refreshStaleCalendars } from "../calendar/store";
import { detectPatterns } from "../patterns/detect";
import { makePatternService, type PatternDeps } from "../patterns/service";
import { todayIn } from "../review/dates";
import { loadRawWindow, type RawWindow } from "../review/load";

export type PatternDay = { patterns: Pattern[]; data: RawWindow };

export async function loadPatternDay(
	userId: string,
	now: Date,
	deps: Partial<Pick<PatternDeps, "store" | "loadRaw" | "purchases">> = {},
): Promise<PatternDay> {
	const loadRaw =
		deps.loadRaw ??
		(async (id: string, today: string) => {
			await refreshStaleCalendars(id, { fetcher: fetchCalendar });
			return loadRawWindow(id, today, today);
		});
	const data = await loadRaw(userId, todayIn(now));
	const service = makePatternService({
		...deps,
		detect: detectPatterns,
		explainer: { write: async () => null, isLive: false },
		loadRaw: async () => data,
		now: () => now,
	});
	const { patterns } = await service.list(userId);
	return { patterns, data };
}
