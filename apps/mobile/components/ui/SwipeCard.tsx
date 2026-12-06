import {
	forwardRef,
	type ReactNode,
	useEffect,
	useImperativeHandle,
} from "react";
import { StyleSheet, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	cancelAnimation,
	Extrapolation,
	interpolate,
	type SharedValue,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { tap } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { colors, radius, space, type } from "@/lib/theme";

// A card you throw (#265). Drag it sideways: past the threshold, or flicked,
// it flies off that side and `onSwipe` says which. Short of it, it springs
// back. While dragged it leans, and a stamp fades in on the side it is
// heading to ("Later", "Yes, Software"). A side that is not allowed
// (`canRight` false) resists, springs back and calls `onBlocked`.
// Vertical drags and taps pass through to what is inside.

export type SwipeSide = "left" | "right";

export type SwipeCardHandle = {
	/** Throws the card off a side, as if swiped (a chip picked, a button). */
	fling: (side: SwipeSide) => void;
};

export type SwipeCardProps = {
	children: ReactNode;
	onSwipe: (side: SwipeSide) => void;
	/** False: a right swipe springs back and calls `onBlocked`. */
	canRight?: boolean;
	onBlocked?: (side: SwipeSide) => void;
	/** The stamps shown while dragging, e.g. "Later" and "Yes, Software". */
	leftLabel?: string;
	rightLabel?: string;
	/** Off while a field inside is being typed in. */
	enabled?: boolean;
	/**
	 * Written while dragging and flying: -1 (gone left) to 1 (gone right).
	 * The deck scales the next card up with it.
	 */
	progress?: SharedValue<number>;
	/** Arrives from this side (an undo brings a card back where it went). */
	enterFrom?: SwipeSide | null;
};

/** How far, as a share of the width, a drag must go to count. */
export const SWIPE_THRESHOLD = 0.3;
/** A flick this fast (pt/s) counts whatever the distance. */
const FLICK = 800;
/** The lean at the threshold, in degrees. */
const LEAN = 8;

const back = { dampingRatio: 0.72, duration: 420 } as const;

export const SwipeCard = forwardRef<SwipeCardHandle, SwipeCardProps>(
	function SwipeCard(
		{
			children,
			onSwipe,
			canRight = true,
			onBlocked,
			leftLabel,
			rightLabel,
			enabled = true,
			progress,
			enterFrom = null,
		},
		ref,
	) {
		const { width } = useWindowDimensions();
		const reduced = useReduceMotion();
		const off = width * 1.3;
		const start = enterFrom === "left" ? -off : enterFrom === "right" ? off : 0;
		const x = useSharedValue(reduced ? 0 : start);
		const y = useSharedValue(0);
		const fade = useSharedValue(reduced && enterFrom ? 0 : 1);
		const armed = useSharedValue(0);
		const gone = useSharedValue(false);

		// An undo: the card comes back from where it left.
		useEffect(() => {
			if (!enterFrom) return;
			if (reduced) fade.set(withTiming(1, timing.fade));
			else x.set(withSpring(0, back));
		}, [enterFrom, reduced, x, fade]);

		const finish = (side: SwipeSide) => onSwipe(side);

		const throwOff = (side: SwipeSide, velocity = 0) => {
			"worklet";
			if (gone.get()) return;
			gone.set(true);
			const sign = side === "right" ? 1 : -1;
			const done = (ok?: boolean) => {
				"worklet";
				if (ok) scheduleOnRN(finish, side);
			};
			if (reduced) {
				fade.set(withTiming(0, timing.leave, done));
				progress?.set(withTiming(sign, timing.leave));
				return;
			}
			x.set(
				withSpring(
					sign * off,
					{
						dampingRatio: 1,
						duration: 320,
						velocity,
						overshootClamping: true,
					},
					done,
				),
			);
			progress?.set(withTiming(sign, timing.easeOut));
		};

		useImperativeHandle(ref, () => ({
			fling: (side) => throwOff(side),
		}));

		const blocked = (side: SwipeSide) => {
			tap();
			onBlocked?.(side);
		};
		const crossed = () => tap();

		const pan = usePanGesture({
			enabled,
			activeOffsetX: [-12, 12],
			failOffsetY: [-14, 14],
			onActivate: () => {
				"worklet";
				cancelAnimation(x);
			},
			onUpdate: (e) => {
				"worklet";
				if (gone.get()) return;
				let dx = e.translationX;
				// Toward a closed side the card follows less and less.
				if (dx > 0 && !canRight) dx = dx * 0.25;
				x.set(dx);
				y.set(e.translationY * 0.15);
				const share = Math.abs(dx) / width;
				const now = share >= SWIPE_THRESHOLD ? 1 : 0;
				if (now !== armed.get()) {
					armed.set(now);
					if (now === 1) scheduleOnRN(crossed);
				}
				progress?.set(
					Math.max(-1, Math.min(1, dx / (width * SWIPE_THRESHOLD))) * 0.999,
				);
			},
			onDeactivate: (e) => {
				"worklet";
				if (gone.get()) return;
				armed.set(0);
				const reach = x.get() + e.velocityX * 0.15;
				const side: SwipeSide | null =
					reach > width * SWIPE_THRESHOLD || e.velocityX > FLICK
						? "right"
						: reach < -width * SWIPE_THRESHOLD || e.velocityX < -FLICK
							? "left"
							: null;
				if (side === "right" && !canRight) {
					scheduleOnRN(blocked, side);
				} else if (side) {
					throwOff(side, e.velocityX);
					return;
				}
				x.set(withSpring(0, { ...back, velocity: e.velocityX }));
				y.set(withSpring(0, back));
				progress?.set(withSpring(0, back));
			},
		});

		const card = useAnimatedStyle(() => {
			const dx = x.get();
			return {
				opacity: fade.get(),
				transform: [
					{ translateX: dx },
					{ translateY: y.get() },
					{
						rotate: `${interpolate(dx, [-width, 0, width], [-LEAN * 2.2, 0, LEAN * 2.2], Extrapolation.CLAMP)}deg`,
					},
				],
			};
		});
		const leftStamp = useAnimatedStyle(() => ({
			opacity: interpolate(
				x.get(),
				[-width * SWIPE_THRESHOLD, -24, 0],
				[1, 0, 0],
				Extrapolation.CLAMP,
			),
		}));
		const rightStamp = useAnimatedStyle(() => ({
			opacity: canRight
				? interpolate(
						x.get(),
						[0, 24, width * SWIPE_THRESHOLD],
						[0, 0, 1],
						Extrapolation.CLAMP,
					)
				: 0,
		}));

		return (
			<GestureDetector gesture={pan}>
				<Animated.View style={card}>
					{children}
					{leftLabel ? (
						<Animated.View
							pointerEvents="none"
							style={[styles.stamp, styles.stampLeft, leftStamp]}
						>
							<Animated.Text style={[styles.stampText, styles.later]}>
								{leftLabel}
							</Animated.Text>
						</Animated.View>
					) : null}
					{rightLabel ? (
						<Animated.View
							pointerEvents="none"
							style={[styles.stamp, styles.stampRight, rightStamp]}
						>
							<Animated.Text style={[styles.stampText, styles.yes]}>
								{rightLabel}
							</Animated.Text>
						</Animated.View>
					) : null}
				</Animated.View>
			</GestureDetector>
		);
	},
);

const styles = StyleSheet.create({
	stamp: {
		position: "absolute",
		top: space.lg,
		paddingHorizontal: space.md,
		paddingVertical: space.xs,
		borderRadius: radius.pill,
		borderWidth: 2,
		backgroundColor: colors.surface,
		maxWidth: "70%",
	},
	stampLeft: {
		right: space.lg,
		borderColor: colors.textMuted,
		transform: [{ rotate: "8deg" }],
	},
	stampRight: {
		left: space.lg,
		borderColor: colors.violet,
		transform: [{ rotate: "-8deg" }],
	},
	stampText: { ...type.label, fontWeight: "700" },
	later: { color: colors.textMuted },
	yes: { color: colors.violet },
});
