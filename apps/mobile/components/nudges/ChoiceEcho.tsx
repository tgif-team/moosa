import { StyleSheet, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Icon, Text, useOnDark } from "@/components/ui";
import { SPARK } from "@/components/ui/glass";
import { formatMoney } from "@/lib/display";
import { timing } from "@/lib/motion";
import { useNudgeEcho } from "@/lib/nudges";
import { colors, radius, space } from "@/lib/theme";

const MARK = 24;
const loose = (text: string) => text.replace(/[\u00a0\u202f]/g, " ");

/**
 * Today's choice from a nudge, said once (#272): "Going to Leves…" while
 * it is planned, then "You picked Leves, 1 600 Ft back toward your Japan
 * trip." once she has paid there, with the amount in ink. Nothing without a
 * choice today. With `goalId`, only the echo for that goal shows.
 */
export function ChoiceEcho({ goalId }: { goalId?: string }) {
	const dark = useOnDark();
	const echo = useNudgeEcho().data?.echo ?? null;
	if (!echo) return null;
	if (goalId !== undefined && echo.goalId !== goalId) return null;

	const picked = echo.status === "picked";
	const amount = echo.kept ? formatMoney(echo.kept) : null;
	// The amount is the one thing said louder than the rest of the line.
	// Spaces compared loosely: the server may group thousands with either.
	const at = amount ? loose(echo.line).indexOf(loose(amount)) : -1;
	const before = at >= 0 ? echo.line.slice(0, at) : echo.line;
	const after = at >= 0 && amount ? echo.line.slice(at + amount.length) : "";

	return (
		<Animated.View
			entering={FadeIn.duration(timing.fade.duration)}
			accessible
			accessibilityRole="text"
			accessibilityLabel={echo.line}
			style={styles.row}
		>
			<View
				style={[
					styles.mark,
					picked
						? styles.markPicked
						: dark
							? styles.markDark
							: styles.markQuiet,
				]}
			>
				<Icon
					name={picked ? "sparkles" : "figure.walk"}
					size={13}
					weight="semibold"
					color={picked ? colors.text : dark ? colors.onDark : colors.textMuted}
				/>
			</View>
			<Text variant="body" tone="muted" style={styles.text}>
				{before}
				{at >= 0 && amount ? (
					<Text style={[styles.amount, dark ? styles.amountDark : null]}>
						{amount}
					</Text>
				) : null}
				{after}
			</Text>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	mark: {
		width: MARK,
		height: MARK,
		borderRadius: radius.pill,
		alignItems: "center",
		justifyContent: "center",
	},
	markPicked: { backgroundImage: SPARK },
	markQuiet: { backgroundColor: colors.surfaceAlt },
	markDark: { backgroundColor: colors.onDarkTrack },
	text: { flex: 1 },
	amount: { fontWeight: "600", color: colors.text },
	amountDark: { color: colors.onDark },
});
