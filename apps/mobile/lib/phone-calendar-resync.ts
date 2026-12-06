// When the phone calendar is sent again (#275 and the real-time follow-up):
// at start, on every return to the foreground, and on a timer while the app
// is open, since the phone gives no event for "a calendar event changed".
// The send itself skips unchanged calendars, so a tick is cheap.

/** How often an open app looks at the phone's calendar again. */
export const RESYNC_EVERY_MS = 30_000;

type AppStateLike = {
	currentState: string | null | undefined;
	addEventListener(
		type: "change",
		listener: (next: string) => void,
	): { remove(): void };
};

type Timers = {
	setInterval(cb: () => void, ms: number): unknown;
	clearInterval(handle: unknown): void;
};

/** Starts the triggers; the returned function stops them. */
export function startPhoneCalendarResync(
	resync: () => void,
	deps: { appState: AppStateLike; timers?: Timers },
): () => void {
	const { appState } = deps;
	const timers: Timers = deps.timers ?? {
		setInterval: (cb, ms) => setInterval(cb, ms),
		clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
	};
	let handle: unknown;
	const start = () => {
		if (handle === undefined) {
			handle = timers.setInterval(resync, RESYNC_EVERY_MS);
		}
	};
	const stop = () => {
		if (handle !== undefined) timers.clearInterval(handle);
		handle = undefined;
	};

	resync();
	if (appState.currentState === "active") start();
	// The send never asks for permission, so the passes through "inactive"
	// (Control Center, the permission prompt) are safe triggers too.
	const sub = appState.addEventListener("change", (next) => {
		if (next === "active") {
			resync();
			start();
		} else stop();
	});
	return () => {
		sub.remove();
		stop();
	};
}
