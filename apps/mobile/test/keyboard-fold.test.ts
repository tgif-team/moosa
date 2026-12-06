import assert from "node:assert/strict";
import { test } from "node:test";
import {
	FOLD_IN_MS,
	FOLD_OUT_MS,
	foldPlan,
	KEYBOARD_CLOSE_MS,
	KEYBOARD_HEAD_START_MS,
	KEYBOARD_LANDED,
	KEYBOARD_LANDED_MS,
	KEYBOARD_OPEN_MS,
	keyboardCloseCurve,
	keyboardCover,
	keyboardMove,
	keyboardOpenCurve,
	liftProgress,
} from "../lib/keyboard-fold.ts";

const moving = { reduced: false };
const reduced = { reduced: true };

test("keyboardCover: the covered height, nothing for a shortcut bar", () => {
	assert.equal(keyboardCover(844, 508), 336);
	assert.equal(keyboardCover(844, 844), 0);
	// A keyboard below the window (already gone) covers nothing.
	assert.equal(keyboardCover(844, 900), 0);
	// A hardware keyboard's shortcut bar is not worth a fold.
	assert.equal(keyboardCover(844, 790), 0);
	assert.equal(keyboardCover(844, 764), 0);
	assert.equal(keyboardCover(844, 763), 81);
	assert.equal(keyboardCover(844, Number.NaN), 0);
});

test("keyboardMove: the fold runs only between hidden and shown", () => {
	assert.equal(keyboardMove(0, 336), "fold");
	assert.equal(keyboardMove(336, 0), "unfold");
	assert.equal(keyboardMove(0, 0), "none");
	// Focus moved to another field with the same keyboard.
	assert.equal(keyboardMove(336, 336), "none");
	// The QuickType bar, or another field's keyboard: a resize, no fold.
	assert.equal(keyboardMove(291, 336), "resize");
	assert.equal(keyboardMove(336, 291), "resize");
});

test("the keyboard curves run 0 to 1, never back, fast first", () => {
	for (const curve of [keyboardOpenCurve, keyboardCloseCurve]) {
		assert.equal(curve(0), 0);
		assert.equal(curve(1), 1);
		let before = 0;
		for (let i = 1; i <= 200; i++) {
			const now = curve(i / 200);
			assert.ok(now >= before, `not monotonic at ${i / 200}`);
			assert.ok(now <= 1, `past the end at ${i / 200}`);
			before = now;
		}
		// Out of range is held at the ends.
		assert.equal(curve(-0.5), 0);
		assert.equal(curve(2), 1);
		// An ease-out: more than half the way in the first fifth.
		assert.ok(curve(0.2) > 0.5);
	}
});

test("liftProgress: opening starts a frame in and still ends at 1", () => {
	const head = keyboardOpenCurve(KEYBOARD_HEAD_START_MS / KEYBOARD_OPEN_MS);
	assert.equal(liftProgress("open", 0), head);
	assert.ok(head > 0 && head < 0.15);
	assert.equal(liftProgress("open", 1), 1);
	// Closing has no head start: a late start down only leaves a gap.
	assert.equal(liftProgress("close", 0), 0);
	assert.equal(liftProgress("close", 1), 1);
	// The shortened opening lands where the keyboard is at the same moment.
	const ms = 200;
	const lift = liftProgress(
		"open",
		ms / (KEYBOARD_OPEN_MS - KEYBOARD_HEAD_START_MS),
	);
	const keyboard = keyboardOpenCurve(
		(ms + KEYBOARD_HEAD_START_MS) / KEYBOARD_OPEN_MS,
	);
	assert.ok(Math.abs(lift - keyboard) < 1e-9);
});

test("foldPlan: keyboard up folds fast while the frame follows it", () => {
	const plan = foldPlan("fold", 250, moving);
	assert.deepEqual(plan.lift, {
		curve: "open",
		duration: KEYBOARD_OPEN_MS - KEYBOARD_HEAD_START_MS,
	});
	assert.equal(plan.room, 0);
	assert.deepEqual(plan.fade, { to: 0, duration: FOLD_OUT_MS, delay: 0 });
	// Gone well before the room has closed under it.
	assert.ok(FOLD_OUT_MS < plan.lift.duration / 2);
});

test("foldPlan: keyboard down fades in with the move, done once landed", () => {
	const plan = foldPlan("unfold", 250, moving);
	assert.deepEqual(plan.lift, { curve: "close", duration: KEYBOARD_CLOSE_MS });
	assert.equal(plan.room, 1);
	// The fade starts with the room opening and ends as the move lands (99%
	// or more of it done), so nothing appears after the motion has stopped,
	// whatever duration the keyboard event reported.
	assert.deepEqual(plan.fade, {
		to: 1,
		duration: KEYBOARD_LANDED_MS,
		delay: 0,
	});
	assert.ok(keyboardCloseCurve(KEYBOARD_LANDED_MS / KEYBOARD_CLOSE_MS) >= 0.99);
	assert.deepEqual(foldPlan("unfold", 900, moving).fade, plan.fade);
});

test("KEYBOARD_LANDED_MS: the first moment the slide down has landed", () => {
	const at = (ms: number) => keyboardCloseCurve(ms / KEYBOARD_CLOSE_MS);
	assert.ok(KEYBOARD_LANDED >= 0.99);
	assert.ok(at(KEYBOARD_LANDED_MS) >= KEYBOARD_LANDED);
	assert.ok(at(KEYBOARD_LANDED_MS - 1) < KEYBOARD_LANDED);
	assert.ok(KEYBOARD_LANDED_MS < KEYBOARD_CLOSE_MS);
	// Under 2 points of a full keyboard (336) still to go: the dots and the
	// title appear where they stay.
	assert.ok((1 - at(KEYBOARD_LANDED_MS)) * 336 < 2);
});

test("foldPlan: a resize only moves the frame's bottom", () => {
	const plan = foldPlan("resize", 250, moving);
	assert.equal(plan.lift.curve, "open");
	assert.ok(plan.lift.duration > 0);
	assert.equal(plan.room, null);
	assert.equal(plan.fade, null);
});

test("foldPlan: a keyboard that does not slide moves nothing", () => {
	// Android reports its keyboard once it is up.
	const up = foldPlan("fold", 0, moving);
	assert.equal(up.lift.duration, 0);
	assert.equal(up.room, 0);
	assert.deepEqual(up.fade, { to: 0, duration: FOLD_OUT_MS, delay: 0 });
	const down = foldPlan("unfold", 0, moving);
	assert.equal(down.lift.duration, 0);
	assert.deepEqual(down.fade, { to: 1, duration: FOLD_IN_MS, delay: 0 });
});

test("foldPlan: Reduce Motion moves nothing and plays no delay games", () => {
	const up = foldPlan("fold", 250, reduced);
	assert.equal(up.lift.duration, 0);
	assert.equal(up.room, 0);
	assert.deepEqual(up.fade, { to: 0, duration: 0, delay: 0 });
	const down = foldPlan("unfold", 250, reduced);
	assert.equal(down.lift.duration, 0);
	assert.equal(down.room, 1);
	assert.deepEqual(down.fade, { to: 1, duration: FOLD_IN_MS, delay: 0 });
	assert.equal(foldPlan("resize", 250, reduced).lift.duration, 0);
});

test("foldPlan: a screen being pushed away still unfolds smoothly", () => {
	// A step left with the keyboard up gets the hide while it slides out of
	// sight: it must run the same unfold, not jump to the open layout.
	const plan = foldPlan("unfold", 250, moving);
	assert.ok(plan.lift.duration > 0);
	assert.ok((plan.fade?.duration ?? 0) > FOLD_IN_MS);
});
