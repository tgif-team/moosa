import { useFocusEffect } from "expo-router";
import { Accelerometer } from "expo-sensors";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, AppState } from "react-native";
import { type TiltState, tiltStep } from "./display";

// How the phone is being held, as two numbers from -1 to 1 that the hero's
// glows follow. Nothing here re-renders React: the listener writes straight
// into two native-driven animated values, so the glow keeps moving while the
// JS thread is busy.

/** 30 readings a second: smooth enough for a slow drift, light on the battery. */
const INTERVAL_MS = 33;

// Native from the start, so writing to them never goes through React.
export const tilt = {
	x: new Animated.Value(0, { useNativeDriver: true }),
	y: new Animated.Value(0, { useNativeDriver: true }),
};

let watchers = 0;
let subscription: { remove: () => void } | null = null;
let state: TiltState | null = null;

function start() {
	if (subscription) return;
	state = null;
	Accelerometer.setUpdateInterval(INTERVAL_MS);
	subscription = Accelerometer.addListener((reading) => {
		state = tiltStep(state, reading);
		tilt.x.setValue(state.x);
		tilt.y.setValue(state.y);
	});
}

function stop() {
	if (!subscription) return;
	subscription.remove();
	subscription = null;
	// Back to centre, so a glow is never left frozen off to one side.
	tilt.x.setValue(0);
	tilt.y.setValue(0);
}

/** Whether the phone's Reduce Motion setting is on. */
export function useReduceMotion(): boolean {
	const [reduced, setReduced] = useState(false);
	useEffect(() => {
		let live = true;
		AccessibilityInfo.isReduceMotionEnabled()
			.then((on) => {
				if (live) setReduced(on);
			})
			.catch(() => {});
		const motion = AccessibilityInfo.addEventListener(
			"reduceMotionChanged",
			setReduced,
		);
		return () => {
			live = false;
			motion.remove();
		};
	}, []);
	return reduced;
}

/**
 * Follows the phone's tilt while the calling screen is in front and the app
 * is open. With Reduce Motion on, or without a motion sensor, nothing moves.
 */
export function useTiltWhileFocused() {
	useFocusEffect(
		useCallback(() => {
			let reduced = false;
			let active = AppState.currentState === "active";
			let watching = false;
			const sync = () => {
				const want = active && !reduced;
				if (want === watching) return;
				watching = want;
				watchers += want ? 1 : -1;
				if (watchers > 0) start();
				else stop();
			};
			AccessibilityInfo.isReduceMotionEnabled()
				.then((on) => {
					reduced = on;
					sync();
				})
				.catch(sync);
			const motion = AccessibilityInfo.addEventListener(
				"reduceMotionChanged",
				(on) => {
					reduced = on;
					sync();
				},
			);
			const app = AppState.addEventListener("change", (next) => {
				active = next === "active";
				sync();
			});
			return () => {
				motion.remove();
				app.remove();
				active = false;
				sync();
			};
		}, []),
	);
}
