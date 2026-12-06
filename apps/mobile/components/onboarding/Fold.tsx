import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, type ViewStyle } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { space } from "@/lib/theme";
import type { KeyboardFold } from "./keyboard";

// Larger than anything the frame folds: the room puts no limit on its content.
const OPEN = 10_000;
// The room reaches this far past the content on each side, so a glyph that
// overhangs its line (the W of a large title) is never clipped.
const BLEED = space.sm;

/**
 * A part of the onboarding frame that folds away while the keyboard is up
 * (the question, the progress, the notice, the second button). It stays
 * mounted: its room closes and opens with the keyboard and clips what is
 * inside, so whatever sits next to it moves exactly as far as the room
 * changes and nothing is ever drawn over it. The content keeps its own size
 * and only fades (see useKeyboardFold). `style` lays out the content: put
 * spacing that should fold with it here, as padding, not on the outside.
 */
export function Fold({
	fold,
	style,
	children,
}: {
	fold: KeyboardFold;
	style?: StyleProp<ViewStyle>;
	children: ReactNode;
}) {
	const { room, shown, up } = fold;
	// The content's own height, measured; -1 until it has been laid out.
	const height = useSharedValue(-1);
	const roomStyle = useAnimatedStyle(() => {
		const open = room.get();
		const full = height.get();
		return { maxHeight: open >= 1 || full < 0 ? OPEN : full * open };
	});
	const fadeStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
	return (
		<Animated.View
			style={[styles.room, roomStyle]}
			// Folded, it is out of reach for touch and for VoiceOver.
			pointerEvents={up ? "none" : "auto"}
			accessibilityElementsHidden={up}
			importantForAccessibility={up ? "no-hide-descendants" : "auto"}
		>
			<Animated.View
				style={[styles.content, style, fadeStyle]}
				onLayout={(e) => height.set(e.nativeEvent.layout.height)}
			>
				{children}
			</Animated.View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	room: { overflow: "hidden", marginHorizontal: -BLEED },
	content: { paddingHorizontal: BLEED },
});
