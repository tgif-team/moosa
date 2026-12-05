import type { Goal, Pattern } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { Button, Card, Text } from "@/components/ui";
import { describeGoal } from "@/lib/display";
import {
	fineMessage,
	type PatternState,
	patternQuestion,
} from "@/lib/patterns";
import { space } from "@/lib/theme";
import { TextLink } from "./TextLink";

export type PatternAnswersProps = {
	pattern: Pattern;
	state: PatternState;
	/** The goal that already covers this pattern, when `state` is "covered". */
	goal?: Goal;
	/** Yes or Tweak was tapped: the goal sheet is about to open. */
	onDraft: () => void;
	/** Saves "Fine for me"; the tab moves on once the list comes back. */
	onFine: () => void;
	/** True while "Fine for me" is being saved. */
	saving: boolean;
};

// The one question on the tab, asked once, under the days. Yes and Fine are
// two ink pills of the same size, side by side, so neither is the lesser
// answer (a white pill all but disappears on the page); Tweak is Yes with the
// goal's fields open, so it is a quiet link. A pattern one of your goals
// already covers shows that goal and keeps only Fine (#182): Yes would make a
// second goal, while Fine still changes how those purchases are scored. Every
// state keeps the same shape: one line in the title style, then what you can
// do about it.
export function PatternAnswers({
	pattern,
	state,
	goal,
	onDraft,
	onFine,
	saving,
}: PatternAnswersProps) {
	const router = useRouter();

	// It covers the whole category, so it says so first. Undo comes after.
	const askFine = () =>
		Alert.alert("Fine for you?", fineMessage(pattern.category), [
			{ text: "Not now", style: "cancel" },
			{ text: "Fine for me", onPress: onFine },
		]);

	if (state === "covered" && goal) {
		const { kind, title } = describeGoal(goal);
		return (
			<Card variant="alt" style={styles.block}>
				<Text variant="title" accessibilityRole="header">
					You already have a goal for this
				</Text>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={`${kind}, ${title}`}
					accessibilityHint="Opens your goals"
					onPress={() => router.navigate("/goals")}
					style={({ pressed }) => pressed && styles.pressed}
				>
					<Card style={styles.goal}>
						<Text variant="label">{kind}</Text>
						<Text variant="amount">{title}</Text>
					</Card>
				</Pressable>
				<Button label="Fine for me" onPress={askFine} loading={saving} />
			</Card>
		);
	}

	const draft = (mode: "yes" | "tweak") => {
		onDraft();
		router.push({
			pathname: "/pattern-goal",
			params: { id: pattern.id, mode },
		});
	};

	return (
		<Card variant="alt" style={styles.block}>
			<Text variant="title" accessibilityRole="header">
				{patternQuestion(pattern)}
			</Text>
			<View style={styles.pills}>
				<View style={styles.pill}>
					<Button
						label="Yes, help me"
						onPress={() => draft("yes")}
						disabled={saving}
					/>
				</View>
				<View style={styles.pill}>
					<Button label="Fine for me" onPress={askFine} loading={saving} />
				</View>
			</View>
			<TextLink
				label="Tweak it first"
				onPress={() => draft("tweak")}
				align="center"
			/>
		</Card>
	);
}

const styles = StyleSheet.create({
	// The same room above as a Section, and its own surface (#96), so the
	// question reads apart from the white day rows and pattern rows.
	block: { marginTop: space.xl, gap: space.md },
	pills: { flexDirection: "row", gap: space.sm },
	pill: { flex: 1 },
	goal: { gap: space.xs },
	pressed: { opacity: 0.8 },
});
