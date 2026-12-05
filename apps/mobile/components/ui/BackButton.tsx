import { useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { base, colors, space } from "@/lib/theme";
import { Text } from "./Text";

// The way back from a pushed screen, drawn like one of the hero's pills. The
// swipe from the left edge still works; this is the visible way.
export function BackButton({ onDark = false }: { onDark?: boolean }) {
	const router = useRouter();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Back"
			// The pill is about 30pt tall; reach 44pt without growing it.
			hitSlop={8}
			onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
			style={({ pressed }) => [
				base.pill,
				styles.button,
				{
					backgroundColor: onDark ? colors.onDarkTrack : colors.onLightTrack,
				},
				pressed && styles.pressed,
			]}
		>
			<Text variant="label" tone={onDark ? "onDark" : "default"}>
				Back
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		alignSelf: "flex-start",
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
	},
	pressed: { opacity: 0.7 },
});
