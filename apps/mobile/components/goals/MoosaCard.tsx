import { Pressable, StyleSheet, View } from "react-native";
import { Icon, Text } from "@/components/ui";
import { glow, SPARK } from "@/components/ui/glass";
import { openMoosa } from "@/lib/moosa-context";
import { colors, radius, space } from "@/lib/theme";

// The way into the goal chat from the Goals tab. Dark on purpose, so it never
// reads as one more goal next to the white goal cards above it. It is a small
// piece of the Today hero: ink to night, the hero's indigo glowing in from the
// bottom right and a hint of peach at the top right, where no text sits. Its
// sparkles sit on the highlight card's lilac to peach, in ink (11:1 or
// better), the same spark as your messages in the chat it opens.
// White text stays above 8:1 and muted above 6.2:1 everywhere on it.

const NIGHT_SKY = [
	glow(colors.peach, 0.12, "ellipse 35% 90% at 100% 0%"),
	glow(colors.indigo, 0.85, "ellipse 80% 180% at 100% 100%"),
	`linear-gradient(180deg, ${colors.ink} 0%, ${colors.night} 100%)`,
].join(", ");

const BADGE = 40;

export function MoosaCard() {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel="Change goals with Moosa"
			accessibilityHint="Say what you'd like and Moosa drafts it."
			onPress={() => openMoosa({ screen: "goals", label: "Your goals" })}
			style={({ pressed }) => [styles.card, pressed && styles.pressed]}
		>
			<View style={styles.badge}>
				<Icon name="sparkles" size={20} color={colors.text} />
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
		backgroundColor: colors.ink,
		backgroundImage: NIGHT_SKY,
		overflow: "hidden",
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
		backgroundColor: colors.lilac,
		backgroundImage: SPARK,
	},
	text: { flex: 1, gap: 2 },
});
