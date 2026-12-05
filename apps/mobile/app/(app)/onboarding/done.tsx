import type { Goal } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { BigNumber, Card, Logo, ScoreBar, Text } from "@/components/ui";
import { describeGoal } from "@/lib/display";
import { goalsKey } from "@/lib/goals";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type DoneState,
	doneState,
	goalsLeftToSave,
	type ReviewLike,
} from "@/lib/onboarding/done";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

export default function DoneStep() {
	const { answers } = useOnboarding();
	const step = useStep("done");
	const queryClient = useQueryClient();
	const [review, setReview] = useState<ReviewLike | null>(null);
	const [reviewLoaded, setReviewLoaded] = useState(false);
	const [finishing, setFinishing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Goals already saved by an earlier tap, so a retry never saves twice.
	const saved = useRef<Goal[]>([]);

	useEffect(() => {
		let live = true;
		onboardingApi.review().then((res) => {
			if (!live) return;
			if (res.ok) setReview(res.data);
			setReviewLoaded(true);
		});
		return () => {
			live = false;
		};
	}, []);

	const state: DoneState = doneState(review, answers.importStage);
	const cards = answers.draft.goalCards;

	async function finish() {
		setFinishing(true);
		setError(null);
		for (const card of goalsLeftToSave(cards, saved.current.length)) {
			const res = await onboardingApi.saveGoal(card);
			if (!res.ok) {
				setFinishing(false);
				setError(
					"Your goals didn't save. Check your connection and try again.",
				);
				return;
			}
			saved.current.push(res.data);
		}
		// Marks onboarding finished. Not needed to move on (the shell follows
		// the goals), so a failure or a server without the route is fine.
		await onboardingApi.complete();
		// Put the goals in the cache first, so the shell moves to the tabs even
		// if the refetch fails.
		queryClient.setQueriesData<Goal[]>({ queryKey: goalsKey }, (old) => [
			...(old ?? []),
			...saved.current,
		]);
		await queryClient.invalidateQueries({ queryKey: goalsKey });
	}

	const ready = state.kind === "ready";
	return (
		<StepScreen
			title={ready ? "Your first score is ready" : "You're all set"}
			why={
				ready
					? "Your history gave Moosa enough to score your days straight away."
					: "We'll learn you for about a week. Your first score unlocks after that."
			}
			onBack={step.goBack}
			primary={{
				label: ready ? "See your score" : "Go to today",
				onPress: finish,
				loading: finishing,
				disabled: cards.length === 0,
			}}
			error={
				error ??
				(cards.length === 0 ? "Add a goal first: go back to the start." : null)
			}
			heroExtra={
				<View style={styles.hero}>
					{state.kind === "learning" ? (
						<>
							<Text variant="label" tone="onDarkMuted">
								Learning you
							</Text>
							<BigNumber
								size="stat"
								value={`day ${state.day}`}
								unit={`of ${state.total}`}
								onDark
							/>
							<ScoreBar
								value={state.fraction}
								onDark
								accessibilityLabel={`Learning you, day ${state.day} of ${state.total}`}
							/>
						</>
					) : state.kind === "learning-unknown" ? (
						reviewLoaded ? null : (
							<BigNumber size="stat" value="" loading onDark />
						)
					) : (
						<Logo onDark size={32} />
					)}
				</View>
			}
		>
			<Text variant="label">
				{cards.length === 1 ? "Your goal" : "Your goals"}
			</Text>
			{cards.map((card, i) => {
				const { kind, title } = describeGoal(card);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: cards have no id until saved
					<Card key={i} style={styles.card}>
						<Text variant="label">{kind}</Text>
						<Text variant="amount">{title}</Text>
					</Card>
				);
			})}
		</StepScreen>
	);
}

const styles = StyleSheet.create({
	hero: { gap: space.sm, marginTop: space.xl },
	card: { gap: space.xs },
});
