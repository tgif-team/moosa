import type { FeedItem } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BigNumber, Text } from "@/components/ui";
import { splitSigned } from "@/lib/balance";
import { dayTitle } from "@/lib/period-dates";
import { colors, radius, space } from "@/lib/theme";

// Holding a transaction (#270, D3): the balance right after it, floating at
// the top of the screen wherever the thread is scrolled, until let go.
export function BalanceHold({
	item,
	today,
}: {
	item: FeedItem | null;
	today: string;
}) {
	const insets = useSafeAreaInsets();
	if (!item?.balanceAfter) return null;
	const { value, unit } = splitSigned(item.balanceAfter);
	return (
		<Animated.View
			key={item.id}
			entering={FadeIn.duration(120)}
			exiting={FadeOut.duration(150)}
			pointerEvents="none"
			style={[styles.wrap, { top: insets.top + space.sm }]}
			accessibilityLiveRegion="polite"
		>
			<View style={styles.pill}>
				<Text variant="label" tone="onDarkMuted">
					{`After ${item.title}, ${dayTitle(item.date, today)}${item.time ? ` ${item.time}` : ""}`}
				</Text>
				<BigNumber value={value} unit={unit} size="figure" onDark />
			</View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	wrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
	pill: {
		backgroundColor: colors.ink,
		borderRadius: radius.md,
		paddingHorizontal: space.xl,
		paddingVertical: space.md,
		alignItems: "center",
		gap: 2,
		shadowColor: colors.ink,
		shadowOpacity: 0.25,
		shadowRadius: 18,
		shadowOffset: { width: 0, height: 8 },
	},
});
