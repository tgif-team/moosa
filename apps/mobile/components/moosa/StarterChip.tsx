import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { base, colors, space } from "@/lib/theme";

// A ready-made first message under Moosa's greeting: a glass pill on the dark
// chat layer. Tapping it sends its words. At least 44pt tall.
export function StarterChip({
	label,
	onPress,
}: {
	label: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
			accessibilityHint="Sends this to Moosa"
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [
				base.pill,
				styles.chip,
				pressed && styles.pressed,
			]}
		>
			<Text variant="amount" tone="onDark">
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	chip: {
		minHeight: 44,
		paddingHorizontal: space.lg,
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { transform: [{ scale: 0.97 }] },
});
