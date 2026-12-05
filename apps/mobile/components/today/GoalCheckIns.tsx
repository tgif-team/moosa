import type { TodayResponse } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { BigNumber, Card, ScoreBar, Stat, Tag, Text } from "@/components/ui";
import { type CheckInCard, checkInCard } from "@/lib/display";
import { space } from "@/lib/theme";

// Where each goal stands. Every fact is a labelled figure or part of the bar,
// and each kind of goal has its own shape, so two goals are told apart at a
// glance: a limit leads with what was spent, a swap with its two counts, a
// saving goal with its target.
export function GoalCheckIns({
	checkIns,
	day,
}: {
	checkIns: TodayResponse["goalCheckIns"];
	/**
	 * The day on screen ("Today", "Yesterday" or an older weekday), named on
	 * that day's figure.
	 */
	day: string;
}) {
	return (
		<>
			{checkIns.map((checkIn) => (
				<GoalCard key={checkIn.goalId} card={checkInCard(checkIn, day)} />
			))}
		</>
	);
}

function GoalCard({ card }: { card: CheckInCard }) {
	const { kind, title, status, headline, bar, figures } = card;
	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Text variant="amount" style={styles.title}>
					{title}
				</Text>
				{/* Ink, not the gradient: on a card the bar already carries it. */}
				<Tag variant={status.tone ? "solid" : "soft"} label={status.label} />
			</View>
			{headline ? (
				<View>
					<BigNumber
						size="figure"
						value={headline.value}
						unit={headline.unit}
					/>
					<Text variant="label">{headline.note}</Text>
				</View>
			) : null}
			{bar ? (
				<ScoreBar
					value={bar.value}
					lead={bar.lead}
					rest={bar.rest}
					tone={status.tone ?? undefined}
					accessibilityLabel={title}
				/>
			) : null}
			{figures.length > 0 ? (
				<View style={styles.figures}>
					{figures.map((figure, i) => (
						<Stat
							// biome-ignore lint/suspicious/noArrayIndexKey: a fixed, ordered list
							key={i}
							label={figure.label}
							value={figure.value}
							unit={figure.unit || undefined}
							// A swap's two counts sit under their own ends of the bar.
							align={kind === "swap" && i === 1 ? "right" : "left"}
						/>
					))}
				</View>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	head: {
		flexDirection: "row",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: space.md,
	},
	title: { flex: 1 },
	figures: { flexDirection: "row", gap: space.md },
});
