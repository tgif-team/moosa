import { StyleSheet, View } from "react-native";
import { Icon, Text } from "@/components/ui";
import { colors, space } from "@/lib/theme";

// An error line on the night sky: white text with a small coral icon before
// it. The coral alone is under 4.5:1 on the hero, so it only colours the icon.
export function HeroError({ message }: { message: string }) {
	return (
		<View accessibilityLiveRegion="polite" style={styles.row}>
			<Icon
				name="exclamationmark.circle.fill"
				size={16}
				color={colors.dangerOnDark}
			/>
			<Text variant="body" tone="onDark" style={styles.text}>
				{message}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xs,
	},
	text: { flexShrink: 1, textAlign: "center" },
});
