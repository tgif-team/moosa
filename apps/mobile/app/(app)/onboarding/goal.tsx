import { useState } from "react";
import { Alert } from "react-native";
import {
	GOAL_QUESTION,
	GOAL_WHY,
	GoalWords,
} from "@/components/onboarding/GoalWords";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { authClient } from "@/lib/auth-client";
import { onboardingApi } from "@/lib/onboarding/api";
import {
	chipGoals,
	cleanCard,
	isoToday,
	knownChips,
	MAX_GOAL_CARDS,
} from "@/lib/onboarding/goals";
import { useOnboarding, useStep } from "@/lib/onboarding/store";

const NOTHING_YET = "Pick one above, or say it in your own words.";
const NO_GOAL =
	"Moosa couldn't make a goal from that. You could pick one above, or add a little more.";

const signOut = {
	label: "Not you? Sign out",
	onPress: () => {
		Alert.alert("Sign out?", "Your goal isn't saved yet.", [
			{ text: "Stay", style: "cancel" },
			{
				text: "Sign out",
				style: "destructive",
				onPress: () => {
					void authClient.signOut().catch(() => {});
				},
			},
		]);
	},
};

export default function GoalStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("goal");
	const [chips, setChips] = useState(() => knownChips(answers.draft.goalChips));
	const [text, setText] = useState(answers.draft.goalText);
	const [drafting, setDrafting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function keep() {
		setError(null);
		const goalCards = chipGoals(chips, isoToday());
		const words = text.trim();
		if (goalCards.length === 0 && !words) {
			setError(NOTHING_YET);
			return;
		}
		if (words) {
			setDrafting(true);
			const res = await onboardingApi.draftGoals(words);
			setDrafting(false);
			// A follow-up or a failure only matters when there is nothing else.
			if (res.ok && "goals" in res.data) goalCards.push(...res.data.goals);
		}
		if (goalCards.length === 0) {
			setError(NO_GOAL);
			return;
		}
		const draft = {
			goalChips: chips,
			goalText: text,
			goalCards: goalCards.slice(0, MAX_GOAL_CARDS).map(cleanCard),
		};
		setAnswers({ draft });
		await step.goNext({ draft });
	}

	return (
		<StepScreen
			scene={2}
			title={GOAL_QUESTION}
			why={GOAL_WHY}
			progress={step.progress}
			primary={{
				label: "Continue",
				onPress: keep,
				loading: drafting || step.saving,
			}}
			secondary={signOut}
			error={error ?? step.error}
		>
			<GoalWords
				chips={chips}
				onChipsChange={(next) => {
					setError(null);
					setChips(next);
				}}
				text={text}
				onTextChange={(next) => {
					setError(null);
					setText(next);
				}}
			/>
		</StepScreen>
	);
}
