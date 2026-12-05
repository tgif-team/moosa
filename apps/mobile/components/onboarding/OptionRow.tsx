import { Pressable, StyleSheet, View } from "react-native";
import { Text, useOnDark } from "@/components/ui";
import { base, colors, radius, space } from "@/lib/theme";

export type OptionRowProps = {
	label: string;
	selected: boolean;
	onPress: () => void;
	/** A quiet second line, e.g. "From your purchases". */
	hint?: string;
};

// One answer in a pick-one list: a white row with a radio mark on the right.
// Selected gets an ink outline and a filled mark with a check. On dark glass
// the row is translucent white and the outline and mark are white.
export function OptionRow({ label, selected, onPress, hint }: OptionRowProps) {
	const dark = useOnDark();
	return (
		<Pressable
			accessibilityRole="radio"
			accessibilityState={{ checked: selected }}
			accessibilityLabel={hint ? `${label}, ${hint}` : label}
			onPress={onPress}
			style={({ pressed }) => [
				base.card,
				base.row,
				styles.row,
				dark && styles.rowDark,
				selected && (dark ? styles.selectedDark : styles.selected),
				pressed && styles.pressed,
			]}
		>
			<View style={styles.text}>
				<Text variant="amount">{label}</Text>
				{hint ? <Text variant="label">{hint}</Text> : null}
			</View>
			<View
				style={[
					styles.mark,
					dark && styles.markDark,
					selected && (dark ? styles.markOnDark : styles.markOn),
				]}
			>
				{selected ? (
					<Text variant="caption" tone={dark ? "default" : "onDark"}>
						✓
					</Text>
				) : null}
			</View>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	row: { minHeight: 52, borderWidth: 1.5, borderColor: "transparent" },
	selected: { borderColor: colors.text },
	rowDark: { backgroundColor: colors.onDarkTrack },
	selectedDark: { borderColor: colors.onDark },
	pressed: { opacity: 0.8 },
	text: { flex: 1, gap: 2, marginRight: space.md },
	mark: {
		width: 22,
		height: 22,
		borderRadius: radius.pill,
		borderWidth: 2,
		borderColor: colors.line,
		alignItems: "center",
		justifyContent: "center",
	},
	markOn: { backgroundColor: colors.text, borderColor: colors.text },
	markDark: { borderColor: colors.onDarkLine },
	markOnDark: { backgroundColor: colors.onDark, borderColor: colors.onDark },
});
