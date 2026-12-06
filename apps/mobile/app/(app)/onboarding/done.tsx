import type { Goal } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { BigNumber, Card, Logo, ScoreBar, Text } from "@/components/ui";
import { describeGoal, savingPurpose } from "@/lib/display";
import { goalsKey } from "@/lib/goals";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	type DoneState,
	doneCopy,
	doneState,
	goalsLeftToSave,
	type ReviewLike,
} from "@/lib/onboarding/done";
import { confirmedHabits } from "@/lib/onboarding/purchases-flow";
import { useOnboarding, useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

export default function DoneStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("done");
	const queryClient = useQueryClient();
	const [review, setReview] = useState<ReviewLike | null>(null);
	const [reviewLoaded, setReviewLoaded] = useState(false);
	const [finishing, setFinishing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Goals already saved by an earlier tap, so a retry never saves twice.
	const saved = useRef<Goal[]>([]);

	const bankPending = answers.bankPending;
	useEffect(() => {
		let live = true;
		(async () => {
			// The bank may have finished sending since the purchases step.
			if (bankPending) {
				const banks = await onboardingApi.bankConnections();
				const still =
					!banks.ok ||
					banks.data.connections.some(
						(c) => c.status === "active" && c.syncing,
					);
				if (live && !still) setAnswers({ bankPending: false });
			}
			const res = await onboardingApi.review();
			if (!live) return;
			if (res.ok) setReview(res.data);
			setReviewLoaded(true);
		})();
		return () => {
			live = false;
		};
	}, [bankPending, setAnswers]);

	const state: DoneState = doneState(review, answers.importStage, {
		bankPending,
		importedDays: answers.imported?.learning.daysWithData ?? null,
	});
	const copy = doneCopy(state);
	const habits = confirmedHabits(answers.habits);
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

	return (
		<StepScreen
			title={copy.title}
			why={copy.why}
			onBack={step.goBack}
			primary={{
				label: copy.primary,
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
					) : state.kind === "learning-unknown" && !reviewLoaded ? (
						<BigNumber size="stat" value="" loading onDark />
					) : state.kind === "learning-unknown" ? null : (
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
				const purpose = savingPurpose(card);
				return (
					// biome-ignore lint/suspicious/noArrayIndexKey: cards have no id until saved
					<Card key={i} style={styles.card}>
						<Text variant="label">{kind}</Text>
						<Text variant="amount">{title}</Text>
						{purpose ? (
							<Text variant="body" tone="muted" numberOfLines={2}>
								{purpose}
							</Text>
						) : null}
					</Card>
				);
			})}
			{habits.length ? (
				<>
					<Text variant="label" style={styles.section}>
						What Moosa already knows about you
					</Text>
					{habits.map((h) => (
						<Card key={h.id} variant="alt">
							<Text variant="body">{h.text}</Text>
						</Card>
					))}
				</>
			) : null}
		</StepScreen>
	);
}

const styles = StyleSheet.create({
	hero: { gap: space.sm, marginTop: space.xl },
	card: { gap: space.xs },
	section: { marginTop: space.sm },
});
