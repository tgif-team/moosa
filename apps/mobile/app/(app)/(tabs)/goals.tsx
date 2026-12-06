import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { MoosaCard } from "@/components/goals/MoosaCard";
import { ChoiceEcho } from "@/components/nudges/ChoiceEcho";
import { ProfileButton } from "@/components/settings/ProfileButton";
import {
	BigNumber,
	Card,
	ErrorState,
	Hero,
	Icon,
	Logo,
	Screen,
	Text,
} from "@/components/ui";
import { describeGoal } from "@/lib/display";
import { useGoals } from "@/lib/goals";
import { colors, HERO_HEIGHT, space } from "@/lib/theme";

// Your goals, read-only. The gear opens goal settings (change a goal's
// details or remove one); the dark card under the list opens the goal chat,
// where Moosa drafts a new goal or a swap from your own words.

const GEAR = 36;

export default function Goals() {
	const router = useRouter();
	const goals = useGoals();
	// The shell only shows the tabs once goals have loaded, so the list is here
	// from the first frame; a failed refresh keeps showing the last good list.
	const list = goals.data ?? [];

	return (
		<Screen
			refresh={goals.refetch}
			hero={
				<Hero height={HERO_HEIGHT / 2}>
					<View style={styles.top}>
						<Logo onDark size={28} />
						<ProfileButton />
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
			<View style={styles.header}>
				<Text variant="caption" tone="muted" accessibilityRole="header">
					Your goals
				</Text>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel="Edit your goals"
					// 36pt circle; reach 44pt without growing it.
					hitSlop={4}
					onPress={() => router.push("/goals-settings")}
					style={({ pressed }) => [styles.gear, pressed && styles.pressed]}
				>
					<Icon name="gearshape" size={17} color={colors.text} />
				</Pressable>
			</View>
			{list.map((goal) => {
				const { kind, title } = describeGoal(goal);
				return (
					<Card key={goal.id} style={styles.goal}>
						<Text variant="label">{kind}</Text>
						<Text variant="amount">{title}</Text>
						<Text variant="body" tone="muted">
							{goal.originalWords}
						</Text>
						<ChoiceEcho goalId={goal.id} />
					</Card>
				);
			})}
			<View style={styles.chat}>
				<MoosaCard />
			</View>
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
	header: {
		flexDirection: "row",
		alignItems: "center",
		justifyContent: "space-between",
	},
	gear: {
		width: GEAR,
		height: GEAR,
		borderRadius: GEAR / 2,
		alignItems: "center",
		justifyContent: "center",
		backgroundColor: colors.surface,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: colors.line,
	},
	pressed: { transform: [{ scale: 0.97 }] },
	goal: { gap: space.xs },
	chat: { marginTop: space.xl },
});
