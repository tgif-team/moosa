import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Chip } from "@/components/onboarding/Chip";
import { Card, Text } from "@/components/ui";
import { useGoals } from "@/lib/goals";
import {
	moneyCopy,
	savingGoalPick,
	useSaving,
	useSetSavingGoal,
} from "@/lib/money";
import { space } from "@/lib/theme";

type Goal = { id: string; label: string };

function Ask({
	name,
	saveKey,
	goals,
}: {
	name: string;
	saveKey: string;
	goals: Goal[];
}) {
	const set = useSetSavingGoal();
	const [picked, setPicked] = useState<string | null>(
		savingGoalPick(name, goals),
	);
	const send = (goalId: string | null) => {
		const before = picked;
		setPicked(goalId);
		set.mutate({ key: saveKey, goalId }, { onError: () => setPicked(before) });
	};
	return (
		<Card style={styles.card}>
			<Text variant="title">{moneyCopy.savingFor(name)}</Text>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={moneyCopy.savingFor(name)}
				style={styles.chips}
			>
				{goals.map((g) => (
					<Chip
						key={g.id}
						role="radio"
						label={g.label}
						selected={picked === g.id}
						onPress={() => send(g.id)}
					/>
				))}
				<Chip
					role="radio"
					label={moneyCopy.notForAGoal}
					selected={false}
					onPress={() => send(null)}
				/>
			</View>
		</Card>
	);
}

export function SavingFor() {
	const saving = useSaving().data ?? [];
	const goals = (useGoals().data ?? [])
		.filter((g) => g.type === "save_toward")
		.map((g) => ({ id: g.id, label: g.originalWords }));
	const asks = saving.filter((s) => s.ask);
	if (asks.length === 0 || goals.length === 0) return null;
	return (
		<View>
			{asks.map((s) => (
				<Ask key={s.key} name={s.name} saveKey={s.key} goals={goals} />
			))}
		</View>
	);
}

const styles = StyleSheet.create({
	card: { gap: space.md, marginBottom: space.md },
	chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
