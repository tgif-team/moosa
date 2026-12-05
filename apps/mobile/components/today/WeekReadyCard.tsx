import { Pressable, StyleSheet, View } from "react-native";
import { Chevron } from "@/components/patterns/Chevron";
import { Card, Text } from "@/components/ui";
import { space } from "@/lib/theme";

// The prompt on Today from Sunday evening through Monday, while a goal still
// waits for its weekly answer. Opens the check-in.
export function WeekReadyCard({ onPress }: { onPress: () => void }) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Your week is ready. Open your weekly check-in"
			onPress={onPress}
			style={({ pressed }) => pressed && styles.pressed}
		>
			<Card variant="highlight" style={styles.card}>
				<View style={styles.text}>
					<Text variant="amount">Your week is ready</Text>
					<Text variant="body">
						See how your goals went and decide what to keep.
					</Text>
				</View>
				<Chevron />
			</Card>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: { flexDirection: "row", alignItems: "center", gap: space.md },
	text: { flex: 1, gap: space.xs },
	pressed: { opacity: 0.6 },
});
