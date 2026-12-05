import { type ReactNode, useState } from "react";
import {
	Pressable,
	type PressableProps,
	type StyleProp,
	type ViewStyle,
} from "react-native";
import Animated, { css } from "react-native-reanimated";
import { cssEaseOut, PRESS_SCALE, timing, useReduceMotion } from "@/lib/motion";

export type PressScaleProps = Omit<PressableProps, "style" | "children"> & {
	/** The look of the thing pressed (fill, padding, radius): it sinks as one. */
	style?: StyleProp<ViewStyle>;
	/** Its place in the layout around it (flex, alignSelf, margin). */
	containerStyle?: StyleProp<ViewStyle>;
	children?: ReactNode;
};

// Press feedback for the day card's chips and rows (#104): the whole surface
// sinks a little the moment a finger lands and comes back on release, label
// and all. With Reduce Motion on it dims instead of moving. Takes every
// Pressable prop; onboarding's Chip keeps its own look.
export function PressScale({
	style,
	containerStyle,
	children,
	onPressIn,
	onPressOut,
	...rest
}: PressScaleProps) {
	const reduced = useReduceMotion();
	const [pressed, setPressed] = useState(false);
	return (
		<Pressable
			// A finger that drifts a little still means the press.
			pressRetentionOffset={16}
			{...rest}
			style={containerStyle}
			onPressIn={(e) => {
				setPressed(true);
				onPressIn?.(e);
			}}
			onPressOut={(e) => {
				setPressed(false);
				onPressOut?.(e);
			}}
		>
			<Animated.View
				style={[
					styles.rest,
					style,
					pressed && (reduced ? styles.dimmed : styles.sunk),
				]}
			>
				{children}
			</Animated.View>
		</Pressable>
	);
}

// Reanimated's own stylesheet: it knows the transition properties.
const styles = css.create({
	rest: {
		opacity: 1,
		transform: [{ scale: 1 }],
		transitionProperty: ["transform", "opacity"],
		transitionDuration: timing.press.duration,
		transitionTimingFunction: cssEaseOut,
	},
	sunk: { transform: [{ scale: PRESS_SCALE }] },
	dimmed: { opacity: 0.8 },
});
