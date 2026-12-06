import { useState } from "react";
import { Alert } from "react-native";
import { GOAL_QUESTION, GoalWords } from "@/components/onboarding/GoalWords";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { authClient } from "@/lib/auth-client";
import { onboardingApi } from "@/lib/onboarding/api";
import { addChipWords, presetFor } from "@/lib/onboarding/chip-input";
import {
	chipGoals,
	cleanCard,
	GOAL_CHIPS,
	GOAL_OWN_LIMITS,
	isoToday,
	knownChips,
	MAX_GOAL_CARDS,
	ownChipGoals,
	ownGoalChips,
	ownGoalText,
	ownGoalWords,
	pickChip,
} from "@/lib/onboarding/goals";
import { useOnboarding, useStep } from "@/lib/onboarding/store";

const NOTHING_YET = "Pick one above, or say it in your own words.";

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
	const [own, setOwn] = useState(() => ownGoalChips(answers.draft.goalText));
	const [typed, setTyped] = useState("");
	const [drafting, setDrafting] = useState(false);
	const [error, setError] = useState<string | null>(null);

	async function keep() {
		setError(null);
		// Words still in the field count as added; a preset's words pick it.
		const preset = presetFor(GOAL_CHIPS, typed);
		const picked =
			preset && !chips.includes(preset) ? pickChip(chips, preset) : chips;
		const goalCards = chipGoals(picked, isoToday());
		const added = addChipWords(
			own,
			preset ? "" : typed,
			GOAL_OWN_LIMITS,
			GOAL_CHIPS,
		);
		if (added.error) {
			setError(added.error);
			return;
		}
		const words = ownGoalWords(added.chips);
		if (goalCards.length === 0 && !words) {
			setError(NOTHING_YET);
			return;
		}
		if (words) {
			setDrafting(true);
			const res = await onboardingApi.draftGoals(words);
			setDrafting(false);
			// A follow-up or a failure still keeps your words: Moosa fills in
			// the rest, and you change it later in Your goals.
			goalCards.push(
				...(res.ok && "goals" in res.data
					? res.data.goals
					: ownChipGoals(added.chips, isoToday())),
			);
		}
		const draft = {
			goalChips: picked,
			goalText: ownGoalText(added.chips),
			goalCards: goalCards.slice(0, MAX_GOAL_CARDS).map(cleanCard),
		};
		setAnswers({ draft });
		// What was saved is what Back shows: the typed words are now a chip.
		setChips(picked);
		setOwn(added.chips);
		setTyped("");
		await step.goNext({ draft });
	}

	return (
		<StepScreen
			scene={2}
			title={GOAL_QUESTION}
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
				own={own}
				onOwnChange={setOwn}
				typed={typed}
				onTypedChange={setTyped}
				onError={setError}
			/>
		</StepScreen>
	);
}
