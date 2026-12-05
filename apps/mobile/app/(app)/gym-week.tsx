import {
	GYM_ANSWER_LABELS,
	GYM_QUESTION,
	type GymAnswer,
	gymAnswerSchema,
} from "@moosa/shared";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { SheetNote } from "@/components/connections/Sheet";
import { Chip } from "@/components/onboarding/Chip";
import { Button, Card, GlassSheet, Text } from "@/components/ui";
import { useAnswerGymWeek, useGymWeek } from "@/lib/gym";
import { space } from "@/lib/theme";

// The weekly gym question (#145), in a glass panel over Today. Opened by the
// Sunday evening push (its week comes along) or the demo controls. A tap
// saves the answer; it can be changed while the panel is open. After a third
// "Not this week" in a row, Moosa's one line about the membership shows here.
export default function GymWeekSheet() {
	const { week } = useLocalSearchParams<{ week?: string }>();
	const router = useRouter();
	const stored = useGymWeek(week);
	const answer = useAnswerGymWeek();
	const [picked, setPicked] = useState<GymAnswer | null>(null);
	const [line, setLine] = useState<string | null>(null);
	const current = picked ?? stored.data?.answer ?? null;

	const pick = (a: GymAnswer) => {
		setPicked(a);
		answer.mutate(
			{ week: stored.data?.week ?? week, answer: a },
			{
				onSuccess: (r) => {
					if (r.line) setLine(r.line);
				},
				onError: () => setPicked(null),
			},
		);
	};

	const note = answer.isError
		? "That didn't save. Check your connection and try again."
		: current && !answer.isPending
			? "Saved."
			: null;

	return (
		<GlassSheet
			header={
				<View style={styles.head}>
					<Text variant="title" accessibilityRole="header">
						{GYM_QUESTION}
					</Text>
					<Text variant="label">
						Once a week, one tap. Your answer never changes your score.
					</Text>
				</View>
			}
			footer={
				current ? (
					<Button label="Done" onPress={() => router.back()} />
				) : undefined
			}
		>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={GYM_QUESTION}
				style={styles.chips}
			>
				{gymAnswerSchema.options.map((a) => (
					<Chip
						key={a}
						role="radio"
						label={GYM_ANSWER_LABELS[a]}
						selected={current === a}
						onPress={() => pick(a)}
					/>
				))}
			</View>
			<SheetNote text={note} error={answer.isError} />
			{line ? (
				<Card style={styles.line}>
					<Text variant="label">From Moosa</Text>
					<Text variant="body">{line}</Text>
				</Card>
			) : null}
		</GlassSheet>
	);
}

const styles = StyleSheet.create({
	head: { gap: space.xs },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
	line: { gap: space.xs },
});
