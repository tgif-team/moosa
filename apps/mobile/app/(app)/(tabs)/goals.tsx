import { StyleSheet, View } from "react-native";
import {
	BigNumber,
	Button,
	Card,
	ErrorState,
	Hero,
	Logo,
	Screen,
	Text,
} from "@/components/ui";
import { authClient } from "@/lib/auth-client";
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
					<Logo onDark size={28} />
					<View style={styles.count}>
						<BigNumber
							value={String(list.length)}
							unit={list.length === 1 ? "goal" : "goals"}
							onDark
						/>
					</View>
					<Text variant="body" tone="onDarkMuted">
						Your own words, turned into something Moosa can follow.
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
			<View style={styles.signOut}>
				<Button
					variant="ghost"
					label="Sign out"
					onPress={() => authClient.signOut().catch(() => {})}
				/>
			</View>
		</Screen>
	);
}

const styles = StyleSheet.create({
	count: { marginTop: space.xxl, marginBottom: space.xs },
	goal: { gap: space.xs },
	signOut: { marginTop: space.xl },
});
