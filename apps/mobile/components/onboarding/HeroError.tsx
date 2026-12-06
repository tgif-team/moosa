import { StyleSheet, View } from "react-native";
import { Icon, Text } from "@/components/ui";
import { colors, type } from "@/lib/theme";

const ICON = 16;
// An inline view sits on the text baseline; this lowers it to the line centre.
const NUDGE = ((type.body.lineHeight ?? 19) - (type.body.fontSize ?? 14)) / 2;

// An error line on the night sky: white text with a small coral icon inline at
// the start of the first line, so icon and text centre as one unit however it
// wraps. The coral alone is under 4.5:1 on the hero, so it only colours the icon.
export function HeroError({ message }: { message: string }) {
	return (
		<View accessibilityLiveRegion="polite">
			<Text variant="body" tone="onDark" style={styles.text}>
				<View style={styles.icon}>
					<Icon
						name="exclamationmark.circle.fill"
						size={ICON}
						color={colors.dangerOnDark}
					/>
				</View>{" "}
				{message}
			</Text>
		</View>
	);
}

const styles = StyleSheet.create({
	icon: { width: ICON, height: ICON, transform: [{ translateY: NUDGE }] },
	text: { textAlign: "center" },
});
