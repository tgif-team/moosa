import { useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { base, colors, space } from "@/lib/theme";

// The way into Settings from the Goals hero, drawn like the hero's Back
// pill so the two read as the same kind of control.
export function SettingsPill() {
	const router = useRouter();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityHint="Opens your connections and account"
			// The pill is about 30pt tall; reach 44pt without growing it.
			hitSlop={8}
			onPress={() => router.push("/settings")}
			style={({ pressed }) => [
				base.pill,
				styles.pill,
				pressed && styles.pressed,
			]}
		>
			<Text variant="label" tone="onDark">
				Settings
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	pill: {
		backgroundColor: colors.onDarkTrack,
		paddingHorizontal: space.lg,
		paddingVertical: space.sm,
	},
	pressed: { opacity: 0.7 },
});
