import assert from "node:assert/strict";
import { test } from "node:test";
import {
	RESYNC_EVERY_MS,
	startPhoneCalendarResync,
} from "../lib/phone-calendar-resync.ts";

/** An AppState and timer pair the test drives by hand. */
function setup(state: string) {
	let listener: ((next: string) => void) | undefined;
	let removed = false;
	let tick: (() => void) | undefined;
	let delay = 0;
	const appState = {
		currentState: state,
		addEventListener: (_: "change", cb: (next: string) => void) => {
			listener = cb;
			return {
				remove: () => {
					removed = true;
				},
			};
		},
	};
	const timers = {
		setInterval: (cb: () => void, ms: number) => {
			tick = cb;
			delay = ms;
			return 1;
		},
		clearInterval: () => {
			tick = undefined;
		},
	};
	let calls = 0;
	const stop = startPhoneCalendarResync(() => calls++, { appState, timers });
	return {
		calls: () => calls,
		stop,
		emit: (next: string) => listener?.(next),
		tick: () => tick?.(),
		ticking: () => tick !== undefined,
		delay: () => delay,
		removed: () => removed,
	};
}

test("sends once at start, then on every tick while the app is open", () => {
	const t = setup("active");
	assert.equal(t.calls(), 1);
	assert.equal(t.delay(), RESYNC_EVERY_MS);
	t.tick();
	t.tick();
	assert.equal(t.calls(), 3);
});

test("stops ticking when the app leaves the foreground", () => {
	const t = setup("active");
	t.emit("background");
	assert.equal(t.ticking(), false);
	assert.equal(t.calls(), 1);
});

test("any return to the foreground sends again and restarts the timer", () => {
	const t = setup("active");
	t.emit("inactive");
	t.emit("active");
	assert.equal(t.calls(), 2);
	assert.equal(t.ticking(), true);
	t.emit("background");
	t.emit("active");
	assert.equal(t.calls(), 3);
});

test("no timer while the app starts in the background", () => {
	const t = setup("background");
	assert.equal(t.ticking(), false);
	t.emit("active");
	assert.equal(t.ticking(), true);
});

test("the cleanup removes the listener and the timer", () => {
	const t = setup("active");
	t.stop();
	assert.equal(t.removed(), true);
	assert.equal(t.ticking(), false);
});
