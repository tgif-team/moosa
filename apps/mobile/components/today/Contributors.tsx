import type { TodayResponse } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Card, ScoreBar, Text } from "@/components/ui";
import {
	contributorLabel,
	keepAmountsTogether,
	scoreFraction,
	scoreTier,
} from "@/lib/display";
import { base, space } from "@/lib/theme";

// The four contributors as bars with their reason, so the score explains
// itself. One with no data that day is not counted, and says so instead of showing zero.
export function Contributors({
	contributors,
}: {
	contributors: TodayResponse["contributors"];
}) {
	return (
		<Card style={styles.card}>
			{contributors.map((c) => {
				const label = contributorLabel(c.key);
				return (
					<View key={c.key} style={styles.item}>
						<View style={base.row}>
							<Text variant="amount">{label}</Text>
							<Text
								variant="amount"
								tone={c.value === null ? "muted" : "default"}
							>
								{c.value === null ? "not counted" : c.value}
							</Text>
						</View>
						{c.value === null ? null : (
							<ScoreBar
								value={scoreFraction(c.value)}
								tone={scoreTier(c.value)}
								accessibilityLabel={label}
							/>
						)}
						<Text variant="body" tone="muted">
							{keepAmountsTogether(c.reason)}
						</Text>
					</View>
				);
			})}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.xl },
	item: { gap: space.sm },
});
