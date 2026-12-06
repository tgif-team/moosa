import { useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { colors } from "@/lib/theme";
import { Icon } from "./Icon";

const SIZE = 44;

// The way back from an opened screen (#236): a round 44pt chevron, top left,
// drawn like the close button on the glass layers so every way out of a
// screen sits in the same spot and looks the same. The swipe from the left
// edge still works; this is the visible way.
export function BackButton({
	onDark = false,
	onPress,
}: {
	onDark?: boolean;
	/** Where back goes, when it isn't simply the screen before (onboarding). */
	onPress?: () => void;
}) {
	const router = useRouter();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Back"
			onPress={
				onPress ??
				(() => (router.canGoBack() ? router.back() : router.replace("/")))
			}
			style={({ pressed }) => [
				styles.button,
				onDark ? styles.dark : styles.light,
				pressed && styles.pressed,
			]}
		>
			<Icon
				name="chevron.left"
				size={17}
				weight="semibold"
				color={onDark ? colors.onDark : colors.text}
			/>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		width: SIZE,
		height: SIZE,
		borderRadius: SIZE / 2,
		alignItems: "center",
		justifyContent: "center",
		borderWidth: StyleSheet.hairlineWidth,
	},
	dark: {
		backgroundColor: colors.onDarkTrack,
		borderColor: colors.onDarkLine,
	},
	light: {
		backgroundColor: colors.surface,
		borderColor: colors.line,
	},
	pressed: { transform: [{ scale: 0.95 }], opacity: 0.8 },
});
