import type { CreateGoal, Goal } from "@moosa/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { StyleSheet, View } from "react-native";
import { Button, Hero, Logo, Screen, Text } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth-client";
import { goalsKey } from "@/lib/goals";
import { HERO_HEIGHT, space } from "@/lib/theme";

// Placeholder until onboarding (#12) lands; replace this whole file. The shell
// shows this route while the user has no goals. To finish onboarding, save a
// goal and invalidate `goalsKey`: the shell then swaps to the tabs by itself.
const SAMPLE_GOAL: CreateGoal = {
	type: "limit",
	originalWords: "spend less on delivery",
	subject: "delivery",
	cap: { amount: "10000", currency: "HUF" },
	period: "week",
};

export default function Onboarding() {
	const queryClient = useQueryClient();
	const save = useMutation({
		mutationFn: () => parseResponse(api.api.goals.$post({ json: SAMPLE_GOAL })),
		// Put the saved goal in the cache first, so the shell moves on even if
		// the refetch fails and a second tap can't save it twice.
		onSuccess: (goal) => {
			queryClient.setQueriesData<Goal[]>({ queryKey: goalsKey }, (old) => [
				...(old ?? []),
				goal,
			]);
			return queryClient.invalidateQueries({ queryKey: goalsKey });
		},
	});

	return (
		<Screen
			tabBar={false}
			hero={
				<Hero height={HERO_HEIGHT / 2}>
					<Logo onDark size={28} />
					<Text variant="title" tone="onDark" style={styles.title}>
						What do you want to change about how you spend?
					</Text>
					<Text variant="body" tone="onDarkMuted">
						Goal setup is on its way. Until then you can start with a sample
						goal.
					</Text>
				</Hero>
			}
		>
			<View style={styles.actions}>
				<Button
					label="Start with a sample goal"
					onPress={() => save.mutate()}
					loading={save.isPending}
				/>
				{save.isError ? (
					<Text variant="body" tone="danger" style={styles.center}>
						That didn't save. Check your connection and try again.
					</Text>
				) : null}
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
	title: { marginTop: space.xxl, marginBottom: space.xs },
	actions: { gap: space.md, marginTop: space.xl },
	center: { textAlign: "center" },
});
