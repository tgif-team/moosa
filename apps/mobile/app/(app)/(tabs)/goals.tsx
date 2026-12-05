import { StyleSheet, View } from "react-native";
import { SettingsPill } from "@/components/connections/SettingsPill";
import {
	BigNumber,
	Card,
	ErrorState,
	Hero,
	Logo,
	Screen,
	Text,
} from "@/components/ui";
import { describeGoal } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { HERO_HEIGHT, space } from "@/lib/theme";

export default function Goals() {
	const goals = useGoals();
	// The shell only shows the tabs once goals have loaded, so the list is here
	// from the first frame; a failed refresh keeps showing the last good list.
	const list = goals.data ?? [];

	return (
		<Screen
			hero={
				<Hero height={HERO_HEIGHT / 2}>
					<View style={styles.top}>
						<Logo onDark size={28} />
						<SettingsPill />
					</View>
					<View style={styles.count}>
						<BigNumber
							value={String(list.length)}
							unit={list.length === 1 ? "goal" : "goals"}
							onDark
						/>
					</View>
					<Text variant="body" tone="onDarkMuted">
						Goals in your own words.
					</Text>
				</Hero>
			}
		>
			{goals.isError ? (
				<ErrorState
					message="Your goals couldn't refresh. This is the last list Moosa has."
					onRetry={() => goals.refetch()}
					retrying={goals.isFetching}
				/>
			) : null}
			{list.map((goal) => {
				const { kind, title } = describeGoal(goal);
				return (
					<Card key={goal.id} style={styles.goal}>
						<Text variant="label">{kind}</Text>
						<Text variant="amount">{title}</Text>
						<Text variant="body" tone="muted">
							{`You said: “${goal.originalWords}”`}
						</Text>
					</Card>
				);
			})}
		</Screen>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	count: { marginTop: space.xxl, marginBottom: space.xs },
	goal: { gap: space.xs },
});
