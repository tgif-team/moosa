import { Pressable, StyleSheet } from "react-native";
import { Text } from "@/components/ui";

// The quietest action on the Patterns tab: plain muted words, the same look
// as Edit and Remove on a goal card. Used where a pill would be too loud
// ("Show all 5 days", "Tweak it first").
export function TextLink({
	label,
	onPress,
	align = "left",
}: {
	label: string;
	onPress: () => void;
	align?: "left" | "center";
}) {
	return (
		<Pressable
			accessibilityRole="button"
			onPress={onPress}
			hitSlop={4}
			style={({ pressed }) => [
				styles.link,
				align === "center" && styles.center,
				pressed && styles.pressed,
			]}
		>
			<Text variant="amount" tone="muted">
				{label}
			</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	link: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
	center: { alignSelf: "center" },
	pressed: { opacity: 0.6 },
});
