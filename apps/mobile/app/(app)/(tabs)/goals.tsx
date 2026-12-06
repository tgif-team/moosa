import { StyleSheet, View } from "react-native";
import { GoalsBucketSlot } from "@/components/goals/BucketSlot";
import { GoalCard } from "@/components/goals/GoalCard";
import { SafeToSpendHero } from "@/components/money/SafeToSpend";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	Card,
	ErrorState,
	Hero,
	Icon,
	Logo,
	PressScale,
	Screen,
	Text,
} from "@/components/ui";
import { useGoalProgress, useGoals } from "@/lib/goals";
import { openMoosa } from "@/lib/moosa-context";
import { isoToday } from "@/lib/onboarding/goals";
import { colors, HERO_HEIGHT, radius, space } from "@/lib/theme";

// Goals (#240): under what's safe to spend each day (#270), every goal as one
// card that answers "am I on track, and what is moving it". Goals change only
// by talking to Moosa: each card's "Adjust with Moosa" opens the one Moosa
// with that goal in view. A trip's bucket (#269) sits in GoalsBucketSlot.

const ORDER = { limit: 0, swap: 1, save_toward: 2 } as const;

const EXAMPLES = ["Spend less on food delivery", "Save for a trip by summer"];

export default function Goals() {
	const goals = useGoals();
	const progress = useGoalProgress();
	// The shell only shows the tabs once goals have loaded, so the list is here
	// from the first frame; a failed refresh keeps showing the last good list.
	// Limits first: they move every day; savings move slowly.
	const list = [...(goals.data ?? [])].sort(
		(a, b) => ORDER[a.type] - ORDER[b.type],
	);
	const byId = new Map((progress.data ?? []).map((p) => [p.id, p]));
	const today = isoToday();

	return (
		<Screen
			refresh={async () => {
				await Promise.all([goals.refetch(), progress.refetch()]);
			}}
			hero={
				<Hero height={Math.round(HERO_HEIGHT * 0.62)}>
					<View style={styles.top}>
						<Logo onDark size={28} />
						<ProfileButton />
					</View>
					<View style={styles.count}>
						<SafeToSpendHero />
					</View>
				</Hero>
			}
		>
			{goals.isError || progress.isError ? (
				<ErrorState
					message="Your goals couldn't refresh. This is the last Moosa has."
					onRetry={() => {
						goals.refetch();
						progress.refetch();
					}}
					retrying={goals.isFetching || progress.isFetching}
				/>
			) : null}
			{list.length > 0 ? (
				<Text variant="caption" tone="muted" accessibilityRole="header">
					Your goals
				</Text>
			) : null}
			{list.map((goal) => (
				<GoalCard
					key={goal.id}
					goal={goal}
					progress={byId.get(goal.id)}
					today={today}
				/>
			))}
			{list.length === 0 ? <NoGoals /> : null}
			<GoalsBucketSlot goals={list} />
		</Screen>
	);
}

// What a goal does for you, with two examples that open Moosa with the words.
function NoGoals() {
	return (
		<Card style={styles.empty}>
			<Text variant="title">A goal Moosa can help with</Text>
			<Text variant="body" tone="muted">
				Say what you'd like to change. Moosa sizes it from what you really
				spend, then shows here each week whether you're on track and which
				purchases moved it.
			</Text>
			{EXAMPLES.map((words) => (
				<PressScale
					key={words}
					accessibilityRole="button"
					accessibilityHint="Opens Moosa with these words."
					onPress={() =>
						openMoosa({ screen: "goals", label: "Your goals" }, words)
					}
					style={styles.example}
				>
					<Icon name="sparkles" size={14} color={colors.violet} />
					<Text variant="amount" style={styles.flex}>
						{words}
					</Text>
					<Icon
						name="chevron.right"
						size={11}
						weight="semibold"
						color={colors.textFaint}
					/>
				</PressScale>
			))}
		</Card>
	);
}

const styles = StyleSheet.create({
	top: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	count: { marginTop: space.xxl, marginBottom: space.xs },
	flex: { flex: 1 },
	empty: { gap: space.md },
	example: {
		flexDirection: "row",
		alignItems: "center",
		gap: space.sm,
		paddingHorizontal: space.md,
		paddingVertical: space.md,
		borderRadius: radius.sm,
		backgroundColor: colors.bg,
	},
});
