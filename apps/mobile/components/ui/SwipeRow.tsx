import { type ReactNode, useEffect } from "react";
import { Pressable, StyleSheet } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
	Extrapolation,
	interpolate,
	useAnimatedStyle,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { tap } from "@/lib/haptics";
import { timing, useReduceMotion } from "@/lib/motion";
import { colors, radius } from "@/lib/theme";
import { Icon, type IconName } from "./Icon";
import { Text } from "./Text";

// A row you swipe left to act on it, like Mail and ChatGPT's list (#263).
// A short swipe opens the action button behind the row; a long one (past
// half the row) runs it at once, with a light haptic as the line is crossed.
// The row then folds its height away. Only horizontal pans start it, so the
// list still scrolls and the glass layer still pulls down.

const ACTION = 88;
const SPRING = { duration: 320, dampingRatio: 1, overshootClamping: true };

export function SwipeRow({
	children,
	onAction,
	actionLabel = "Delete",
	actionIcon = "trash",
	open: openId,
	id,
	onOpen,
}: {
	children: ReactNode;
	/** Runs after the row has folded away. */
	onAction: () => void;
	actionLabel?: string;
	actionIcon?: IconName;
	/** The id of the row that is open in the list; others close. */
	open?: string | null;
	id: string;
	onOpen?: (id: string | null) => void;
}) {
	const reduced = useReduceMotion();
	const x = useSharedValue(0);
	const start = useSharedValue(0);
	const width = useSharedValue(0);
	const height = useSharedValue<number | null>(null);
	const past = useSharedValue(false);

	// Another row opened: this one closes.
	useEffect(() => {
		if (openId !== id && x.get() !== 0) x.set(withSpring(0, SPRING));
	}, [openId, id, x]);

	const fold = () => {
		"worklet";
		const h = height.get() ?? 0;
		height.set(h);
		height.set(
			withTiming(0, timing.leave, (done) => {
				if (done) scheduleOnRN(onAction);
			}),
		);
	};

	const run = () => {
		x.set(
			withTiming(-width.get(), timing.leave, (done) => {
				if (done) fold();
			}),
		);
	};

	const pan = usePanGesture({
		activeOffsetX: [-12, 12],
		failOffsetY: [-10, 10],
		onActivate: () => {
			"worklet";
			start.set(x.get());
		},
		onUpdate: (e) => {
			"worklet";
			const next = Math.min(0, start.get() + e.translationX);
			x.set(next);
			const over = -next > width.get() * 0.5;
			if (over !== past.get()) {
				past.set(over);
				scheduleOnRN(tap);
			}
		},
		onDeactivate: (e) => {
			"worklet";
			const end = x.get() + e.velocityX * 0.1;
			if (-x.get() > width.get() * 0.5) {
				past.set(false);
				x.set(
					withTiming(-width.get(), timing.leave, (done) => {
						if (done) fold();
					}),
				);
				return;
			}
			const opened = end < -ACTION / 2;
			x.set(
				withSpring(opened ? -ACTION : 0, { ...SPRING, velocity: e.velocityX }),
			);
			scheduleOnRN(onOpen ?? (() => {}), opened ? id : null);
		},
	});

	const row = useAnimatedStyle(() => ({
		transform: [{ translateX: x.get() }],
	}));
	const behind = useAnimatedStyle(() => ({
		opacity: interpolate(
			-x.get(),
			[0, ACTION * 0.6],
			[0, 1],
			Extrapolation.CLAMP,
		),
	}));
	const shell = useAnimatedStyle(() => {
		const h = height.get();
		return h === null
			? {}
			: { height: h, opacity: reduced ? 1 : Math.min(1, h / 40) };
	});

	return (
		<Animated.View
			style={[styles.shell, shell]}
			onLayout={(e) => {
				width.set(e.nativeEvent.layout.width);
			}}
		>
			<Animated.View style={[styles.behind, behind]}>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={actionLabel}
					onPress={run}
					style={({ pressed }) => [styles.action, pressed && styles.pressed]}
				>
					<Icon
						name={actionIcon}
						size={17}
						weight="semibold"
						color={colors.onDark}
					/>
					<Text variant="label" tone="onDark">
						{actionLabel}
					</Text>
				</Pressable>
			</Animated.View>
			<GestureDetector gesture={pan}>
				<Animated.View
					style={row}
					accessibilityActions={[{ name: "delete", label: actionLabel }]}
					onAccessibilityAction={(e) => {
						if (e.nativeEvent.actionName === "delete") run();
					}}
				>
					{children}
				</Animated.View>
			</GestureDetector>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	shell: { overflow: "hidden", borderRadius: radius.md },
	behind: {
		...StyleSheet.absoluteFill,
		flexDirection: "row",
		justifyContent: "flex-end",
		backgroundColor: colors.danger,
		borderRadius: radius.md,
	},
	action: {
		width: ACTION,
		alignItems: "center",
		justifyContent: "center",
		gap: 2,
	},
	pressed: { opacity: 0.7 },
});
