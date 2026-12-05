import type { TodayResponse } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Card, ScoreBar, Text } from "@/components/ui";
import { checkInSummary } from "@/lib/display";
import { space } from "@/lib/theme";

// Where each goal stands for its week or month, and the room left for today.
export function GoalCheckIns({
	checkIns,
}: {
	checkIns: TodayResponse["goalCheckIns"];
}) {
	return (
		<>
			{checkIns.map((checkIn) => {
				const { title, status, progress, lines } = checkInSummary(checkIn);
				return (
					<Card key={checkIn.goalId} style={styles.card}>
						<View style={styles.head}>
							<Text variant="amount">{title}</Text>
							<Text variant="label">{status}</Text>
						</View>
						{progress === null ? null : (
							<ScoreBar value={progress} accessibilityLabel={title} />
						)}
						{lines.length > 0 ? (
							<View style={styles.lines}>
								{lines.map((line) => (
									<Text key={line} variant="body" tone="muted">
										{line}
									</Text>
								))}
							</View>
						) : null}
					</Card>
				);
			})}
		</>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: { gap: 2 },
	lines: { gap: 2 },
});
