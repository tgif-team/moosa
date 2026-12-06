import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text } from "@/components/ui";
import { addCopy } from "@/lib/add";
import { colors, space } from "@/lib/theme";

const SIZE = 36;

/**
 * The top of the "+" sheet: its title, and once a choice is open a round
 * back chevron to the three choices, drawn like the glass close button.
 */
export function StepHeader({
	title,
	onBack,
}: {
	title: string;
	onBack?: () => void;
}) {
	return (
		<View style={styles.row}>
			{onBack ? (
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={addCopy.back}
					onPress={onBack}
					hitSlop={(44 - SIZE) / 2}
					style={({ pressed }) => [styles.back, pressed && styles.pressed]}
				>
					<Icon
						name="chevron.left"
						size={15}
						weight="semibold"
						color={colors.onDark}
					/>
				</Pressable>
			) : null}
			<Text variant="title" accessibilityRole="header" style={styles.title}>
				{title}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		minHeight: SIZE,
	},
	back: {
		width: SIZE,
		height: SIZE,
		borderRadius: SIZE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.onDarkTrack,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.onDarkLine,
	},
	pressed: { transform: [{ scale: 0.95 }], opacity: 0.8 },
	title: { flex: 1 },
});
