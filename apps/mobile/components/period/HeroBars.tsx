import type { PeriodSummary } from "@moosa/shared";
import { Pressable, StyleSheet, View } from "react-native";
import { colors, space } from "@/lib/theme";

type Bar = PeriodSummary["bars"][number];

const HEIGHT = 40;

// The period's days as a slim strip in the Money hero (#267, D13): how the
// spending fell, at a glance. A bar opens that day (or week) in the feed.
export function HeroBars({
	bars,
	onOpen,
}: {
	bars: Bar[];
	onOpen: (bar: Bar) => void;
}) {
	const max = Math.max(1, ...bars.map((b) => Number(b.spent.amount)));
	return (
		<View style={styles.row} accessibilityRole="adjustable">
			{bars.map((b) => {
				const v = Number(b.spent.amount);
				const h = v > 0 ? Math.max(3, Math.round((v / max) * HEIGHT)) : 2;
				return (
					<Pressable
						key={b.from}
						disabled={b.future}
						onPress={() => onOpen(b)}
						hitSlop={{ top: 8, bottom: 8 }}
						accessibilityRole="button"
						accessibilityLabel={`${b.label}: ${Math.round(v)} spent`}
						style={styles.cell}
					>
						<View
							style={[
								styles.bar,
								{ height: h },
								b.today && styles.today,
								b.future && styles.future,
								v === 0 && styles.zero,
							]}
						/>
					</Pressable>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: "row",
		alignItems: "flex-end",
		height: HEIGHT,
		gap: 3,
		marginTop: space.lg,
	},
	cell: { flex: 1, height: HEIGHT, justifyContent: "flex-end" },
	bar: {
		borderRadius: 2,
		backgroundColor: colors.onDarkFaint,
	},
	today: { backgroundColor: colors.peach },
	future: { backgroundColor: colors.onDarkTrack },
	zero: { backgroundColor: colors.onDarkTrack },
});
