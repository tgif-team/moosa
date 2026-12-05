import type { NoticedHabit, NoticedHabitAnswer } from "@moosa/shared";
import { StyleSheet, View } from "react-native";
import { Card, Text } from "@/components/ui";
import { habitAnswerLine } from "@/lib/onboarding/purchases-flow";
import { space } from "@/lib/theme";
import { Chip } from "./Chip";

// A habit Moosa noticed: the sentence, the evidence behind it, and two quick
// answers. Answering is optional; the chosen answer turns ink with a check
// and a short thank-you line, so it feels done in one tap.
export function HabitCard({
	habit,
	onAnswer,
}: {
	habit: NoticedHabit;
	onAnswer: (answer: NoticedHabitAnswer) => void;
}) {
	const line = habitAnswerLine(habit.answer);
	return (
		<Card style={styles.card}>
			<Text variant="amount">{habit.text}</Text>
			{habit.evidence ? <Text variant="label">{habit.evidence}</Text> : null}
			<View style={styles.answers} accessibilityRole="radiogroup">
				<Chip
					role="radio"
					label="Yes, that's me"
					selected={habit.answer === "yes"}
					onPress={() => onAnswer("yes")}
				/>
				<Chip
					role="radio"
					label="Not quite"
					selected={habit.answer === "no"}
					onPress={() => onAnswer("no")}
				/>
			</View>
			{line ? (
				<Text variant="label" accessibilityLiveRegion="polite">
					{line}
				</Text>
			) : null}
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.sm },
	answers: {
		flexDirection: "row",
		flexWrap: "wrap",
		gap: space.sm,
		marginTop: space.xs,
	},
});
