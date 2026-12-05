import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
	cancelAnimation,
	useAnimatedStyle,
	useSharedValue,
	withRepeat,
	withSequence,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { untilHidden, untilShown } from "@/lib/loading";
import {
	BREATHE,
	LOADING_HOLD,
	LOADING_WAIT,
	timing,
	useReduceMotion,
} from "@/lib/motion";
import { colors } from "@/lib/theme";
import { glow } from "./glass";
import { Logo } from "./Logo";
import { holdStatusBar, releaseStatusBar } from "./statusBar";
import { useOnDark } from "./tone";

// The loading moment (#174): the Spark M stands still while a soft indigo
// glow behind it breathes, swelling and settling in opacity. Nothing else
// moves. With Reduce Motion on the glow fades in and stays still.

// The native splash stays until the launch frame has drawn the same mark:
// hidden on the first frame, the mark blinks out while its image loads (#206).
SplashScreen.preventAutoHideAsync().catch(() => {});

const SIZES = {
	/** In-page loads, inside `Loading`. The size of the plain mark. */
	small: 32,
	/** App start: the native splash's logo (app.json, `imageWidth` 96). */
	large: 96,
} as const;

/** The glow's box, as a multiple of the logo, centred on it. */
const GLOW_SCALE = 3;
const SHAPE = "ellipse 50% 50% at 50% 50%";
// The hero's indigo at its own strength on ink; on a light page only a tint,
// so the ink logo keeps its contrast and the page stays calm.
const GLOW_ON_DARK = glow(colors.indigo, 0.85, SHAPE);
const GLOW_ON_LIGHT = glow(colors.indigo, 0.3, SHAPE);

export type LoadingMarkProps = {
	size?: keyof typeof SIZES;
	/** White logo on ink. Without it, read from the surface (`OnDark`). */
	onDark?: boolean;
	/** Whether the glow is showing. App start keeps it off for the wait. */
	glowing?: boolean;
	/** The mark's image is there to be seen. */
	onLogoLoadEnd?: () => void;
};

export function LoadingMark({
	size = "small",
	onDark,
	glowing = true,
	onLogoLoadEnd,
}: LoadingMarkProps) {
	const surfaceDark = useOnDark();
	const dark = onDark ?? surfaceDark;
	const reduced = useReduceMotion();
	const opacity = useSharedValue(0);
	useEffect(() => {
		if (!glowing) {
			cancelAnimation(opacity);
			opacity.set(0);
			return;
		}
		// In over `fade` to the settled glow, then the breath, for as long as
		// it is on screen. With Reduce Motion on it stops at the settled glow.
		const appear = withTiming(BREATHE.rest, timing.fade);
		opacity.set(
			reduced
				? appear
				: withSequence(
						appear,
						withRepeat(
							withSequence(
								withTiming(BREATHE.peak, timing.breathe),
								withTiming(BREATHE.rest, timing.breathe),
							),
							-1,
						),
					),
		);
		return () => cancelAnimation(opacity);
	}, [glowing, reduced, opacity]);
	const glowStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));

	const logo = SIZES[size];
	const box = logo * GLOW_SCALE;
	const offset = (logo - box) / 2;
	return (
		<View
			style={{ width: logo, height: logo }}
			accessible={false}
			importantForAccessibility="no-hide-descendants"
			accessibilityElementsHidden
		>
			<Animated.View
				pointerEvents="none"
				style={[
					styles.glow,
					{
						top: offset,
						left: offset,
						width: box,
						height: box,
						backgroundImage: dark ? GLOW_ON_DARK : GLOW_ON_LIGHT,
					},
					glowStyle,
				]}
			/>
			<Logo
				variant="mark"
				onDark={dark}
				size={logo}
				onLoadEnd={onLogoLoadEnd}
			/>
		</View>
	);
}

/**
 * The first frame while the session loads: ink, with the large mark where
 * the native splash had it, so nothing jumps when the splash hands over. The
 * glow joins after `LOADING_WAIT`; once it has, the frame stays at least
 * `LOADING_HOLD`. When `ready`, it fades out over `fade` over the app, which
 * is already mounted underneath, and then leaves the tree.
 */
export function LaunchFrame({ ready }: { ready: boolean }) {
	const startedAt = useRef(Date.now()).current;
	const [shownAt, setShownAt] = useState<number | null>(null);
	const [leaving, setLeaving] = useState(false);
	const [gone, setGone] = useState(false);
	const opacity = useSharedValue(1);

	// Light icons while the dark frame is up; let go as it starts to fade, and
	// on unmount so the bar is never left held.
	useEffect(() => {
		holdStatusBar("light");
		return releaseStatusBar;
	}, []);

	// The wait: the glow only joins a load that is still running after it.
	useEffect(() => {
		if (ready || shownAt !== null) return;
		const timer = setTimeout(
			() => setShownAt(Date.now()),
			untilShown(startedAt, Date.now(), LOADING_WAIT),
		);
		return () => clearTimeout(timer);
	}, [ready, shownAt, startedAt]);

	// The hand-over, once the hold (if the glow showed) is over.
	useEffect(() => {
		if (!ready) return;
		const timer = setTimeout(
			() => {
				setLeaving(true);
				// In case the image never reported: the splash must not stay.
				SplashScreen.hide();
				releaseStatusBar();
				opacity.set(
					withTiming(0, timing.fade, (done) => {
						if (done) scheduleOnRN(setGone, true);
					}),
				);
			},
			untilHidden(shownAt, Date.now(), LOADING_HOLD),
		);
		return () => clearTimeout(timer);
	}, [ready, shownAt, opacity]);

	const frameStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
	if (gone) return null;
	return (
		<Animated.View
			pointerEvents={leaving ? "none" : "auto"}
			style={[styles.frame, frameStyle]}
			accessible
			accessibilityRole="progressbar"
			accessibilityLabel="Moosa"
		>
			<LoadingMark
				size="large"
				onDark
				glowing={shownAt !== null}
				// A frame after the load, so the image has been drawn.
				onLogoLoadEnd={() => requestAnimationFrame(() => SplashScreen.hide())}
			/>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	glow: { position: "absolute" },
	frame: {
		position: "absolute",
		top: 0,
		right: 0,
		bottom: 0,
		left: 0,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.ink,
	},
});
