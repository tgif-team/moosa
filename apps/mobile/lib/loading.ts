// When the loading moment (#174) shows and how long it stays, kept free of
// React Native so the tests can run it. Times are in ms from one clock
// (Date.now()); the wait and the hold come from `lib/motion.ts`.

/**
 * How long until a loading moment that started at `startedAt` should show:
 * 0 means now. A fast load ends inside the wait and never shows it.
 */
export function untilShown(
	startedAt: number,
	now: number,
	wait: number,
): number {
	if (wait <= 0) return 0;
	return Math.min(wait, Math.max(0, startedAt + wait - now));
}

/**
 * How much longer a loading moment that showed at `shownAt` must stay before
 * it hands over, so it never flashes: 0 means it may go now. `null`: it never
 * showed, so there is nothing to hold.
 */
export function untilHidden(
	shownAt: number | null,
	now: number,
	hold: number,
): number {
	if (shownAt === null || hold <= 0) return 0;
	return Math.min(hold, Math.max(0, shownAt + hold - now));
}
