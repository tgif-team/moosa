import type { DayComparison } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { comparisonBasis, comparisonSides } from "@/lib/days";
import { colors, radius, space } from "@/lib/theme";

// Busy days against free days (#239): one sentence, the two figures it rests
// on as two bars of the same scale, and the days it counted. A fact, not a
// question: nothing to answer, so no buttons.
export function Comparison({
	comparison,
	onDay,
}: {
	comparison: DayComparison;
	/** "busy" or "free" when the day on screen is one of its days. */
	onDay: "busy" | "free" | null;
}) {
	const sides = comparisonSides(comparison);
	const high = comparison.higher === "busy" ? comparison.busy : comparison.free;
	const low = comparison.higher === "busy" ? comparison.free : comparison.busy;
	const shareLow = Number(high.perDay.amount)
		? Number(low.perDay.amount) / Number(high.perDay.amount)
		: 0;
	return (
		<Card style={styles.card}>
			<Text variant="label">Busy and free days</Text>
			<Text variant="title">{comparison.sentence}</Text>
			<View style={styles.bars} accessibilityElementsHidden>
				{sides.map((s, i) => (
					<View key={s.label} style={styles.row}>
						<Text variant="label" style={styles.side}>
							{s.label}
						</Text>
						<View style={styles.track}>
							<View
								style={[
									styles.fill,
									{ width: `${(i === 0 ? 1 : shareLow) * 100}%` },
									i === 1 && styles.fillLow,
								]}
							/>
						</View>
						<Text variant="amount" style={styles.value}>
							{s.value}
						</Text>
					</View>
				))}
			</View>
			<Text variant="label" tone="muted">
				{comparisonBasis(comparison)} Found with your calendar and your
				purchases.
			</Text>
			{onDay ? (
				<Text variant="label">This day counts as a {onDay} day.</Text>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	bars: { gap: space.sm },
	row: { flexDirection: "row", alignItems: "center", gap: space.sm },
	side: { width: 64 },
	track: { flex: 1, height: 8 },
	fill: {
		height: 8,
		borderRadius: radius.pill,
		backgroundColor: colors.violet,
	},
	fillLow: { backgroundColor: colors.lilac },
	value: { minWidth: 78, textAlign: "right", fontVariant: ["tabular-nums"] },
});
