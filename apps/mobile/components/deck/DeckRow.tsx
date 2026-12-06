import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { Icon, PressScale, Text } from "@/components/ui";
import type { DeckScope } from "@/lib/deck";
import { fadeIn } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

/**
 * The way into the question deck (#265): one slim row, never a card stack.
 * A small fanned stack hints at what opens; the count sits in its pill.
 */
export function DeckRow({
	title,
	body,
	count,
	scope,
}: {
	title: string;
	body?: string;
	count: number;
	scope: DeckScope;
}) {
	const router = useRouter();
	return (
		<Animated.View entering={fadeIn}>
			<PressScale
				accessibilityRole="button"
				accessibilityLabel={body ? `${title}. ${body}` : title}
				onPress={() =>
					router.push({ pathname: "/questions", params: { scope } })
				}
				style={styles.row}
			>
				<View style={styles.stack} accessible={false}>
					<View style={[styles.sheet, styles.back]} />
					<View style={[styles.sheet, styles.front]}>
						<Text style={styles.count}>{count > 99 ? "99+" : count}</Text>
					</View>
				</View>
				<View style={styles.text}>
					<Text variant="amount" numberOfLines={2}>
						{title}
					</Text>
					{body ? (
						<Text variant="label" numberOfLines={1}>
							{body}
						</Text>
					) : null}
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
	stack: { width: 38, height: 38, justifyContent: "center" },
	sheet: {
		position: "absolute",
		width: 28,
		height: 34,
		borderRadius: 7,
	},
	back: {
		left: 9,
		top: 0,
		backgroundColor: colors.lilac,
		transform: [{ rotate: "10deg" }],
	},
	front: {
		left: 2,
		top: 3,
		backgroundColor: colors.violet,
		alignItems: "center",
		justifyContent: "center",
		transform: [{ rotate: "-6deg" }],
	},
	count: {
		color: colors.onDark,
		fontSize: 13,
		fontWeight: "700",
		fontVariant: ["tabular-nums"],
	},
	text: { flex: 1, gap: 2 },
});
