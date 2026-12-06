import type { SourceGift } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/components/ui";
import { space } from "@/lib/theme";

export const GIFT_TITLES: Record<SourceGift["source"], string> = {
	calendar: "Calendar",
	workouts: "Training days",
	bank: "Bank",
	statement: "Bank statement",
};

// What one connection gave Moosa (#239): the line from the server, and each
// pattern found with it as a link to Your days. A connection that has given
// nothing yet says what it still needs, so no data feels taken for nothing.
export function Gift({
	gift,
	title = true,
}: {
	gift: SourceGift;
	/** False inside the connection's own sheet, which already names it. */
	title?: boolean;
}) {
	const router = useRouter();
	return (
		<View style={styles.gift}>
			{title ? <Text variant="amount">{GIFT_TITLES[gift.source]}</Text> : null}
			<Text variant="body" tone="muted">
				{gift.line}
			</Text>
			{gift.patterns.map((p) => (
				<Pressable
					key={p.id}
					accessibilityRole="link"
					accessibilityHint="Opens Your days"
					onPress={() => router.navigate("/patterns")}
					hitSlop={4}
					style={({ pressed }) => pressed && styles.pressed}
				>
					<Text variant="body" style={styles.link}>
						{p.title}
					</Text>
				</Pressable>
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	gift: { gap: space.xs },
	link: { textDecorationLine: "underline" },
	pressed: { opacity: 0.6 },
});
