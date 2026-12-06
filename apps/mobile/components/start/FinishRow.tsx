import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { Icon, PressScale, Text } from "@/components/ui";
import { startCopy } from "@/lib/daily-start";
import { fadeIn } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

/**
 * What a skipped morning flow left (#315), as one slim row on Today: the
 * purchases still waiting and how yesterday felt. It opens the flow on
 * its filling-in step; never a big card on Today.
 */
export function FinishRow({ left }: { left: number }) {
	const router = useRouter();
	if (left <= 0) return null;
	return (
		<Animated.View entering={fadeIn}>
			<PressScale
				accessibilityRole="button"
				accessibilityLabel={`${startCopy.finishRow(left)}. ${startCopy.finishDetail}`}
				onPress={() =>
					router.push({ pathname: "/start", params: { step: "fill" } })
				}
				style={styles.row}
			>
				<View style={styles.badge} accessible={false}>
					<Text style={styles.count}>{left}</Text>
				</View>
				<View style={styles.text}>
					<Text variant="amount">{startCopy.finishRow(left)}</Text>
					<Text variant="label">{startCopy.finishDetail}</Text>
				</View>
				<Icon
					name="chevron.right"
					size={14}
					weight="semibold"
					color={colors.textFaint}
				/>
			</PressScale>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
		backgroundColor: colors.surface,
		borderRadius: radius.md,
		paddingVertical: space.md,
		paddingHorizontal: 14,
		minHeight: 60,
	},
	badge: {
		width: 32,
		height: 32,
		borderRadius: radius.pill,
		backgroundColor: colors.violet,
		alignItems: "center",
		justifyContent: "center",
	},
	count: {
		color: colors.onDark,
		fontSize: 14,
		fontWeight: "700",
		fontVariant: ["tabular-nums"],
	},
	text: { flex: 1, gap: 2 },
});
