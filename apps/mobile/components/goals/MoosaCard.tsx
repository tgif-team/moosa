import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text } from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";

// The way into the goal chat from the Goals tab. Dark on purpose, so it never
// reads as one more goal next to the white goal cards above it.

const BADGE = 40;

export function MoosaCard() {
	const router = useRouter();
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Change goals with Moosa"
			accessibilityHint="Say what you'd like and Moosa drafts it."
			onPress={() => router.push("/goals-chat")}
			style={({ pressed }) => [styles.card, pressed && styles.pressed]}
		>
			<View style={styles.badge}>
				<Icon name="sparkles" size={20} color={colors.onDark} />
			</View>
			<View style={styles.text}>
				<Text variant="amount" tone="onDark">
					Change goals with Moosa
				</Text>
				<Text variant="label" tone="onDarkMuted">
					Say what you'd like and Moosa drafts it.
				</Text>
			</View>
			<Icon
				name="chevron.right"
				size={13}
				weight="semibold"
				color={colors.onDarkFaint}
			/>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	card: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		backgroundColor: colors.night,
		borderRadius: radius.md,
		padding: space.lg,
	},
	pressed: { transform: [{ scale: 0.97 }] },
	badge: {
		width: BADGE,
		height: BADGE,
		borderRadius: BADGE / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.violet,
	},
	text: { flex: 1, gap: 2 },
});
