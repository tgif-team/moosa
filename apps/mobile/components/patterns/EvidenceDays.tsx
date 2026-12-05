import type { PatternEvidenceDay } from "@moosa/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { ListRow, ScoreBar, Text } from "@/components/ui";
import { dayShares, evidenceRow, visibleDays } from "@/lib/patterns";
import { base, space } from "@/lib/theme";
import { Chevron } from "./Chevron";

// The proof under the count: the days it happened, newest first, each opening
// that day's purchase. Two show at first, so the question below them is on
// screen without scrolling; the rest are one tap away, from the header line.
export function EvidenceDays({ days }: { days: PatternEvidenceDay[] }) {
	const router = useRouter();
	const [expanded, setExpanded] = useState(false);
	const shown = visibleDays(days, expanded);
	// Against the biggest of all the days, not only the ones shown, so a bar
	// keeps its length when "Show all" opens.
	const shares = dayShares(days);
	return (
		<View style={styles.section}>
			<View style={[base.row, styles.header]}>
				<Text variant="caption" tone="muted" accessibilityRole="header">
					The days behind it
				</Text>
				{shown.length < days.length ? (
					<Pressable
						accessibilityRole="button"
						// One line of small text: reach 44pt without growing it.
						hitSlop={16}
						onPress={() => setExpanded(true)}
						style={({ pressed }) => pressed && styles.pressed}
					>
						<Text variant="label">{`Show all ${days.length} days`}</Text>
					</Pressable>
				) : null}
			</View>
			{shown.map((day, i) => {
				const row = evidenceRow(day);
				return (
					<ListRow
						key={day.date}
						title={row.title}
						subtitle={row.subtitle}
						money={row.money}
						trailing={
							<View style={[base.row, styles.end]}>
								{/* What the day came to, as a length (#96). The amount
								    is already in the row's words, so the bar is not
								    read out. */}
								<View
									style={styles.amount}
									accessibilityElementsHidden
									importantForAccessibility="no-hide-descendants"
								>
									<ScoreBar value={shares[i] ?? 0} />
								</View>
								<Chevron />
							</View>
						}
						onPress={() =>
							router.push({
								pathname: "/transaction/[id]",
								params: { id: row.transactionId },
							})
						}
					/>
				);
			})}
		</View>
	);
}

const styles = StyleSheet.create({
	// No room above: it is the first thing under the hero, as on Today.
	section: { gap: space.sm },
	header: { minHeight: 20 },
	end: { gap: space.md },
	amount: { width: 64 },
	pressed: { opacity: 0.6 },
});
