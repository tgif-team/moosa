import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { base, colors, space } from "@/lib/theme";

export type ChipProps = {
	label: string;
	selected: boolean;
	onPress: () => void;
	/** "checkbox" for multi-select (default), "radio" for pick-one. */
	role?: "checkbox" | "radio";
};

// A selectable pill. Selected is ink with white text and a check mark, so the
// state never depends on colour alone. At least 44pt tall.
export function Chip({
	label,
	selected,
	onPress,
	role = "checkbox",
}: ChipProps) {
	return (
		<Pressable
			accessibilityRole={role}
			accessibilityState={{ checked: selected }}
			accessibilityLabel={label}
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [
				base.pill,
				styles.chip,
				selected && styles.selected,
				pressed && styles.pressed,
			]}
		>
			<Text variant="amount" tone={selected ? "onDark" : "default"}>
				{selected ? `✓  ${label}` : label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	chip: {
		minHeight: 44,
		paddingHorizontal: space.lg,
		justifyContent: "center",
		backgroundColor: colors.surface,
		borderWidth: 1,
		borderColor: colors.line,
	},
	selected: { backgroundColor: colors.text, borderColor: colors.text },
	pressed: { opacity: 0.8 },
});
