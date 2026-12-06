// The keyboard fold of the onboarding frame (StepScreen, AuthFrame), kept
// free of React Native so the tests can run it: which keyboard change folds
// the question away or back, and the timing each part of the frame follows.
// The curves are worklets: the frame's bottom follows them on the UI thread
// once a frame (components/onboarding/keyboard.ts).

/** Less than this covered is a hardware keyboard's shortcut bar: no fold. */
export const KEYBOARD_MIN = 80;

/**
 * How long the iOS keyboard really slides, whatever duration its event
 * reports (250 ms): Reanimated measured 30 frames at 60 fps opening and 31
 * closing for its own keyboard tracking, with the curves below.
 */
export const KEYBOARD_OPEN_MS = 480;
export const KEYBOARD_CLOSE_MS = 496;
/**
 * The keyboard event reaches JavaScript about a frame after the keyboard
 * starts to move, so the frame starts its rise this far into the curve and
 * the keyboard never covers the button on the way up. On the way down a late
 * start only leaves a gap above the keyboard, so there is none.
 */
export const KEYBOARD_HEAD_START_MS = 16;
/** The folding parts leave this fast as the keyboard comes up. */
export const FOLD_OUT_MS = 120;
/** And come back over this once it has gone down: the kit's `fade`. */
export const FOLD_IN_MS = 200;

/**
 * How far a keyboard whose top edge is at `keyboardTop` covers the bottom of
 * a window `windowHeight` tall. 0 for a hardware keyboard's shortcut bar.
 */
export function keyboardCover(windowHeight: number, keyboardTop: number) {
	const covered = Math.max(0, windowHeight - keyboardTop);
	return covered > KEYBOARD_MIN ? covered : 0;
}

/**
 * - fold: the keyboard came up; the question folds away.
 * - unfold: it went down; the question comes back.
 * - resize: it changed height while up (the QuickType bar, another field's
 *   keyboard): only the frame's bottom follows, the fold does not run again.
 * - none: nothing to do (focus moved to another field, same keyboard).
 */
export type KeyboardMove = "fold" | "unfold" | "resize" | "none";

/** What a keyboard going from `before` to `after` points high asks of the frame. */
export function keyboardMove(before: number, after: number): KeyboardMove {
	if (before === after) return "none";
	if (before === 0) return "fold";
	if (after === 0) return "unfold";
	return "resize";
}

/** The keyboard's slide up, 0..1 over `KEYBOARD_OPEN_MS`: fast, then settling. */
export function keyboardOpenCurve(x: number): number {
	"worklet";
	const t = Math.min(1, Math.max(0, x));
	const u = 1 - t;
	return 1 - u ** 4.62 - 2.44 * t * u ** 9.82 - 0.22 * t * t * u ** 2.09;
}

/** The keyboard's slide down, 0..1 over `KEYBOARD_CLOSE_MS`. */
export function keyboardCloseCurve(x: number): number {
	"worklet";
	const t = Math.min(1, Math.max(0, x));
	const u = 1 - t;
	return 1 - u ** 5.65 - 2.74 * t * u ** 8.38 - 0.93 * t * t * u ** 3.29;
}

/** How much of its slide down the keyboard has done when it counts as landed. */
export const KEYBOARD_LANDED = 0.995;

/**
 * When the keyboard's slide down has landed, in ms from its start: 379 of
 * its 496, with under 2 points of a full keyboard still to go. The folding
 * parts start to fade in here, so what they sit next to has stopped moving.
 */
export const KEYBOARD_LANDED_MS = landedAt(KEYBOARD_LANDED);

function landedAt(share: number) {
	let ms = 0;
	while (
		ms < KEYBOARD_CLOSE_MS &&
		keyboardCloseCurve(ms / KEYBOARD_CLOSE_MS) < share
	) {
		ms++;
	}
	return ms;
}

export type LiftCurve = "open" | "close";

/**
 * Where the frame's bottom is, 0..1 of its way, at `x` (0..1) of the lift's
 * own duration. Opening starts `KEYBOARD_HEAD_START_MS` into the curve, which
 * the shorter duration in `foldPlan` makes up for, so both end together.
 */
export function liftProgress(curve: LiftCurve, x: number): number {
	"worklet";
	if (curve === "close") return keyboardCloseCurve(x);
	const from = KEYBOARD_HEAD_START_MS / KEYBOARD_OPEN_MS;
	return keyboardOpenCurve(from + Math.min(1, Math.max(0, x)) * (1 - from));
}

export type FoldPlan = {
	/**
	 * The frame's bottom (the footer, right above the keyboard) moves to the
	 * keyboard's new top over `duration` ms on `curve`. 0: at once.
	 */
	lift: { duration: number; curve: LiftCurve };
	/**
	 * The room the folding parts take: 0 folded, 1 open, on the lift's
	 * duration and curve. null: it stays as it is.
	 */
	room: 0 | 1 | null;
	/** The folding parts' opacity, after `delay` ms. null: it stays. */
	fade: { to: 0 | 1; duration: number; delay: number } | null;
};

/**
 * How the frame answers a keyboard `move` whose event reported `duration` ms
 * (0: the keyboard did not slide, as on Android). Reduce Motion: nothing
 * slides; the folding parts go at once and come back with a short fade.
 */
export function foldPlan(
	move: Exclude<KeyboardMove, "none">,
	duration: number,
	{ reduced }: { reduced: boolean },
): FoldPlan {
	const slides = !reduced && duration > 0;
	const curve: LiftCurve = move === "unfold" ? "close" : "open";
	const lift = {
		curve,
		duration: !slides
			? 0
			: curve === "open"
				? KEYBOARD_OPEN_MS - KEYBOARD_HEAD_START_MS
				: KEYBOARD_CLOSE_MS,
	};
	if (move === "resize") return { lift, room: null, fade: null };
	if (move === "fold") {
		return {
			lift,
			room: 0,
			fade: { to: 0, duration: reduced ? 0 : FOLD_OUT_MS, delay: 0 },
		};
	}
	// Unfold: the layout follows the keyboard down first, and the question,
	// progress and second button fade in where they belong once it has
	// landed, so the dots never travel with Continue while they appear.
	return {
		lift,
		room: 1,
		fade: {
			to: 1,
			duration: FOLD_IN_MS,
			delay: slides ? KEYBOARD_LANDED_MS : 0,
		},
	};
}
