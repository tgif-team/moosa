import type { Goal } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Logo } from "@/components/ui";
import { goalsKey } from "@/lib/goals";
import { onboardingApi } from "@/lib/onboarding/api";
import { goalsLeftToSave } from "@/lib/onboarding/done";
import { useOnboarding } from "@/lib/onboarding/store";

export default function DoneStep() {
	const { answers } = useOnboarding();
	const router = useRouter();
	const queryClient = useQueryClient();
	const [finishing, setFinishing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	// Goals already saved by an earlier tap, so a retry never saves twice.
	const saved = useRef<Goal[]>([]);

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
			scene={0}
			centered
			hideLogo
			visual={<Logo variant="mark" onDark size={96} />}
			title="You're all set"
			primary={
				cards.length === 0
					? {
							label: "Add a goal",
							onPress: () => router.replace("/onboarding/goal"),
						}
					: { label: "Open Moosa", onPress: finish, loading: finishing }
			}
			error={error}
		/>
	);
}
