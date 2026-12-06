import type { Goal, Pattern } from "@moosa/shared";
import { useRouter } from "expo-router";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { EvidenceDays } from "@/components/patterns/EvidenceDays";
import { OccasionBar } from "@/components/patterns/OccasionBar";
import { TextLink } from "@/components/patterns/TextLink";
import { Button, Card, ScoreBar, Text } from "@/components/ui";
import { NOT_ME_MESSAGE, usesWords } from "@/lib/days";
import { describeGoal } from "@/lib/display";
import {
	fineMessage,
	occasions,
	patternFraction,
	patternKind,
	patternState,
	patternSummary,
	patternTitle,
} from "@/lib/patterns";
import { colors, radius, space } from "@/lib/theme";

export type LifePatternProps = {
	pattern: Pattern;
	goals: readonly Goal[];
	/** The day on screen counts toward this pattern. */
	onDay: boolean;
	onFine: () => void;
	onNotMe: () => void;
	/** Which answer is being saved, if any. */
	saving: "fine" | "not_me" | null;
};

// One life ↔ money pattern (#239): what keeps happening, in words, with what
// it was found with, the days behind it, and three answers. Yes opens the
// goal sheet; Fine for me sets the spending aside; Not me says the pattern is
// wrong about you and hides only it.
export function LifePattern({
	pattern,
	goals,
	onDay,
	onFine,
	onNotMe,
	saving,
}: LifePatternProps) {
	const router = useRouter();
	const segments = occasions(pattern);
	const covered = patternState(pattern, goals) === "covered";
	const goal = covered
		? goals.find((g) => g.id === pattern.coveredByGoalId)
		: undefined;

	const askFine = () =>
		Alert.alert("Fine for you?", fineMessage(pattern.category), [
			{ text: "Not now", style: "cancel" },
			{ text: "Fine for me", onPress: onFine },
		]);
	const askNotMe = () =>
		Alert.alert("Not you?", NOT_ME_MESSAGE, [
			{ text: "Keep it", style: "cancel" },
			{ text: "Not me", onPress: onNotMe },
		]);
	const yes = () =>
		router.push({
			pathname: "/pattern-goal",
			params: { id: pattern.id, mode: "yes" },
		});

	return (
		<Card style={[styles.card, onDay && styles.onDay]}>
			<View style={styles.head}>
				<Text variant="label">{patternKind(pattern.situation)}</Text>
				{onDay ? (
					<View style={styles.today}>
						<Text variant="tag" tone="onDark">
							This day
						</Text>
					</View>
				) : null}
			</View>
			<Text variant="title" accessibilityRole="header">
				{patternTitle(pattern)}
			</Text>
			<Text variant="body">{pattern.sentence}</Text>
			<View accessible accessibilityLabel={patternSummary(pattern)}>
				{segments ? (
					<OccasionBar filled={segments} />
				) : (
					<ScoreBar value={patternFraction(pattern)} />
				)}
			</View>
			<Text variant="label" tone="muted">
				{usesWords(pattern)}
			</Text>
			<EvidenceDays days={pattern.evidence} />

			{covered && goal ? (
				<Pressable
					accessibilityRole="button"
					accessibilityHint="Opens your goals"
					onPress={() => router.navigate("/goals")}
					style={({ pressed }) => [styles.goal, pressed && styles.pressed]}
				>
					<Text variant="label">Your goal already covers this</Text>
					<Text variant="amount">{describeGoal(goal).title}</Text>
				</Pressable>
			) : null}

			<View style={styles.pills}>
				{covered ? null : (
					<View style={styles.pill}>
						<Button
							label="Yes, help me"
							onPress={yes}
							disabled={saving !== null}
						/>
					</View>
				)}
				<View style={styles.pill}>
					<Button
						label="Fine for me"
						variant={covered ? "primary" : "secondary"}
						onPress={askFine}
						loading={saving === "fine"}
						disabled={saving === "not_me"}
					/>
				</View>
			</View>
			<TextLink
				label={saving === "not_me" ? "Saving…" : "Not me"}
				onPress={askNotMe}
				align="center"
			/>
		</Card>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md },
	onDay: { borderWidth: 1.5, borderColor: colors.violet },
	head: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	today: {
		backgroundColor: colors.violet,
		borderRadius: radius.pill,
		paddingHorizontal: space.sm,
		paddingVertical: 2,
	},
	goal: {
		backgroundColor: colors.surfaceAlt,
		borderRadius: radius.sm,
		padding: space.md,
		gap: space.xs,
	},
	pressed: { opacity: 0.8 },
	pills: { flexDirection: "row", gap: space.sm },
	pill: { flex: 1 },
});
