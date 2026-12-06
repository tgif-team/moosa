import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { base, colors, space } from "@/lib/theme";

// A ready-made first message under Moosa's greeting: a glass pill on the dark
// chat layer. Tapping it sends its words. At least 44pt tall.
export function StarterChip({
	label,
	onPress,
	count,
	hint = "Sends this to Moosa",
}: {
	label: string;
	onPress: () => void;
	/** A number in a small pill after the words ("Sort my purchases 7"). */
	count?: number;
	hint?: string;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={count === undefined ? label : `${label}, ${count}`}
			accessibilityHint={hint}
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
			{count !== undefined ? (
				<Text variant="tag" style={styles.count}>
					{count}
				</Text>
			) : null}
		</Pressable>
	);
}

const styles = StyleSheet.create({
	chip: {
		minHeight: 44,
		paddingHorizontal: space.lg,
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { transform: [{ scale: 0.97 }] },
	count: {
		minWidth: 22,
		paddingHorizontal: 7,
		paddingVertical: 3,
		borderRadius: 11,
		overflow: "hidden",
		textAlign: "center",
		color: colors.ink,
		backgroundColor: colors.onDark,
	},
});
