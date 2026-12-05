import type { WeekGoal } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { BigNumber, Button, Card, ScoreBar, Tag, Text } from "@/components/ui";
import { space } from "@/lib/theme";
import {
	answerLine,
	WEEK_LAST_GOAL_LINE,
	type WeekAnswer,
	weekGoalCard,
} from "@/lib/week";

export type WeekGoalCardProps = {
	goal: WeekGoal;
	complete: boolean;
	answer: WeekAnswer | undefined;
	canDrop: boolean;
	dropping: boolean;
	onKeep: () => void;
	onAdjust: () => void;
	onDrop: () => void;
	onChange: () => void;
};

// One goal in the weekly check-in: how the week went, then Keep, Adjust or
// Drop. Once answered it folds to one line; a dropped goal stays folded.
export function WeekGoalCard({
	goal,
	complete,
	answer,
	canDrop,
	dropping,
	onKeep,
	onAdjust,
	onDrop,
	onChange,
}: WeekGoalCardProps) {
	const card = weekGoalCard(goal, complete);

	if (answer !== undefined) {
		return (
			<Card style={styles.answered}>
				<Text variant="amount" style={styles.title} numberOfLines={1}>
					{card.title}
				</Text>
				<Text variant="label">{answerLine(answer)}</Text>
				{answer === "drop" ? null : (
					<Button variant="ghost" label="Change" onPress={onChange} />
				)}
			</Card>
		);
	}

	return (
		<Card style={styles.card}>
			<View style={styles.head}>
				<Text variant="amount" style={styles.title}>
					{card.title}
				</Text>
				<Tag variant={card.tag.variant} label={card.tag.label} />
			</View>
			{card.headline ? (
				<View>
					<BigNumber
						size="figure"
						value={card.headline.value}
						unit={card.headline.unit}
					/>
					<Text variant="label">{card.headline.note}</Text>
				</View>
			) : null}
			{card.bar !== null ? (
				<ScoreBar
					value={card.bar}
					// Only a slipped week takes a tier; held and no data keep the
					// brand gradient. A swap's other side is drawn in ink.
					tone={goal.outcome === "slipped" ? "low" : undefined}
					rest={goal.kind === "swap"}
					accessibilityLabel={card.title}
				/>
			) : null}
			{card.line ? <Text variant="body">{card.line}</Text> : null}
			<View style={styles.actions}>
				<View style={styles.action}>
					<Button label="Keep" onPress={onKeep} />
				</View>
				<View style={styles.action}>
					<Button variant="secondary" label="Adjust" onPress={onAdjust} />
				</View>
				<View style={styles.action}>
					<Button
						variant="ghost"
						label="Drop"
						onPress={onDrop}
						disabled={!canDrop}
						loading={dropping}
					/>
				</View>
			</View>
			{canDrop ? null : <Text variant="label">{WEEK_LAST_GOAL_LINE}</Text>}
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
	actions: { flexDirection: "row", gap: space.sm },
	action: { flex: 1 },
	answered: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.md,
	},
});
