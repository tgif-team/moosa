import { useRouter } from "expo-router";
import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { settingsCopy } from "@/lib/settings-copy";
import { base, colors, space } from "@/lib/theme";

// The way into Settings from a hero, drawn like the hero's other pills.
export function SettingsButton() {
	const router = useRouter();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={settingsCopy.open}
			hitSlop={8}
			onPress={() => router.push("/settings")}
			style={({ pressed }) => [
				base.pill,
				styles.button,
				pressed && styles.pressed,
			]}
		>
			<Text variant="label" tone="onDark">
				{settingsCopy.open}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	button: {
		backgroundColor: colors.onDarkTrack,
		paddingHorizontal: space.md,
		paddingVertical: space.sm,
	},
	pressed: { opacity: 0.7 },
});
