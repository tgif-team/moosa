import { useEffect, useRef, useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
import {
	cubicBezier,
	Easing,
	Keyframe,
	ReduceMotion,
	type SharedValue,
	useReducedMotion,
	useSharedValue,
	type WithTimingConfig,
	withTiming,
} from "react-native-reanimated";

// The motion kit (#104): every curve and duration by name, and one way to ask
// about Reduce Motion. The table is in docs/DESIGN.md, Motion. Screens take
// their timing from here and never write a duration or a curve of their own.

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

// Reanimated only knows whether Reduce Motion was on when the app started,
// and with it on it skips a timing altogether. The kit asks the phone itself
// (useReduceMotion) and chooses what to play, so nothing here is left for
// Reanimated to skip.
const always = { reduceMotion: ReduceMotion.Never } as const;

export const timing = {
	/** Content entering and leaving, where no other row fits. */
	easeOut: { duration: 200, easing: EASE_OUT, ...always },
	/** The score's count-up, once per reviewed day. */
	count: { duration: 600, easing: Easing.out(Easing.cubic), ...always },
	/** The score changing while it is watched. */
	roll: { duration: 300, easing: EASE_OUT, ...always },
	/** The unfinished number turning white. */
	finish: { duration: 250, easing: EASE_OUT, ...always },
	/** The day card's old content leaving, to the left by `SWAP_DISTANCE`. */
	swapOut: { duration: 150, easing: EASE_OUT, ...always },
	/** The day card's new content arriving, from `SWAP_DISTANCE` to the right. */
	swapIn: { duration: 200, easing: EASE_OUT, ...always },
	/** Chips and rows in the day card, under a finger. */
	press: { duration: 120, easing: EASE_OUT, ...always },
	/** A row or card unfolding into the page. */
	enter: { duration: 250, easing: EASE_OUT, ...always },
	/** A row or card folding away. */
	leave: { duration: 150, easing: EASE_OUT, ...always },
	/** Loaded content, and every change while Reduce Motion is on. */
	fade: { duration: 200, easing: EASE_OUT, ...always },
	/**
	 * One half of the loading glow's breath (#174): it swells over this, then
	 * settles over it again. The one loop allowed: content is on its way.
	 */
	breathe: { duration: 1600, easing: Easing.inOut(Easing.sin), ...always },
} satisfies Record<string, WithTimingConfig>;

/** The loading glow's opacity, settled and swelled. Reduce Motion: `rest`. */
export const BREATHE = { rest: 0.55, peak: 1 } as const;
/** How long a load runs before the loading moment shows, in ms. */
export const LOADING_WAIT = 400;
/** How long the loading moment stays at least once its glow showed, in ms. */
export const LOADING_HOLD = 600;

/** How far the day card's content travels as it swaps, in points. */
export const SWAP_DISTANCE = 16;
/** How far a chip or a row sinks under a finger. */
export const PRESS_SCALE = 0.97;
/** How far an entering row or card rises as it unfolds, in points. */
export const ENTER_RISE = 8;
/** The ease-out curve again, in the form Reanimated's CSS transitions take. */
export const cssEaseOut = cubicBezier(0.23, 1, 0.32, 1);

export const fadeIn = new Keyframe({
	0: { opacity: 0 },
	100: { opacity: 1, easing: timing.fade.easing },
})
	.duration(timing.fade.duration)
	.reduceMotion(ReduceMotion.Never);

// Reduce Motion, asked once for the whole app and kept current: null until
// the phone has answered.
let live: boolean | null = null;
let watching = false;
const listeners = new Set<() => void>();

function hear(on: boolean) {
	if (live === on) return;
	live = on;
	for (const tell of listeners) tell();
}

function subscribe(tell: () => void) {
	if (!watching) {
		watching = true;
		AccessibilityInfo.isReduceMotionEnabled()
			.then(hear)
			.catch(() => {});
		AccessibilityInfo.addEventListener("reduceMotionChanged", hear);
	}
	listeners.add(tell);
	return () => {
		listeners.delete(tell);
	};
}

/**
 * Whether the phone's Reduce Motion setting is on, now. Right from the first
 * render (what Reanimated read at launch) and current after a change in
 * Settings, which Reanimated's own `useReducedMotion` never hears about.
 */
export function useReduceMotion(): boolean {
	const atLaunch = useReducedMotion();
	return useSyncExternalStore(subscribe, () => live ?? atLaunch);
}

export type Moving = {
	/** Where the number is right now, on the UI thread. */
	value: SharedValue<number>;
	/** 1, except while a change fades in (Reduce Motion): use it as opacity. */
	fade: SharedValue<number>;
};

export type MovingOptions = {
	/** Count up from here when the number first appears. Without it, no entrance. */
	countFrom?: number;
	/** A change that should fade even with motion on. Pass a stable function. */
	fadeWhen?: (from: number, to: number) => boolean;
};

/**
 * A number that moves to `target` on the UI thread, with no React render per
 * frame. It counts up once when it first appears (if `countFrom` is given),
 * rolls on every later change, and picks up from wherever it is when a new
 * target interrupts it. With Reduce Motion on it jumps and fades in instead.
 * RollingNumber and an animated ScoreBar both stand on it, which is what
 * keeps the number and the bar in step.
 */
export function useMoving(
	target: number,
	{ countFrom, fadeWhen }: MovingOptions = {},
): Moving {
	const reduced = useReduceMotion();
	const from =
		countFrom !== undefined && countFrom !== target ? countFrom : null;
	const value = useSharedValue(from !== null && !reduced ? from : target);
	const fade = useSharedValue(from !== null && reduced ? 0 : 1);
	// The target last acted on, so a render for any other reason moves nothing.
	const shown = useRef<number | null>(null);
	useEffect(() => {
		const before = shown.current;
		shown.current = target;
		if (before === target) return;
		if (before === null) {
			if (from === null) {
				// Nothing to play: be at the target, whatever was cut short.
				value.set(target);
				fade.set(1);
			} else if (reduced) fade.set(withTiming(1, timing.fade));
			else value.set(withTiming(target, timing.count));
			return;
		}
		if (reduced || fadeWhen?.(before, target)) {
			value.set(target);
			fade.set(0);
			fade.set(withTiming(1, timing.fade));
		} else {
			value.set(withTiming(target, timing.roll));
		}
	}, [target, from, reduced, fadeWhen, value, fade]);
	// Reanimated stops a shared value's animation when its effects are torn
	// down (a screen put away mid-roll, StrictMode's second pass). Forgetting
	// the target then makes the next pass start again instead of standing still.
	useEffect(
		() => () => {
			shown.current = null;
		},
		[],
	);
	return { value, fade };
}
