import { TYPICAL_SPENDING_OPTIONS, type TypicalSpending } from "@moosa/shared";
import { useState } from "react";
import { OptionRow } from "@/components/onboarding/OptionRow";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { spendingGuess } from "@/lib/onboarding/purchases";
import { useOnboarding, useStep } from "@/lib/onboarding/store";

export default function SpendingStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("spending");
	// With imported history, offer what the purchases show instead of asking cold.
	const guess = answers.typicalSpending
		? null
		: spendingGuess(answers.imported);
	const [choice, setChoice] = useState<TypicalSpending | null>(
		answers.typicalSpending ?? guess,
	);
	const guessLabel = TYPICAL_SPENDING_OPTIONS.find(
		(o) => o.key === guess,
	)?.label;

	async function save() {
		if (!choice) return;
		setAnswers({ typicalSpending: choice });
		await step.goNext({ typicalSpending: choice });
	}

	return (
		<StepScreen
			title={
				guessLabel
					? `Looks like about ${guessLabel} a month. Right?`
					: "Roughly how much do you spend in a usual month, rent excluded?"
			}
			why={
				guessLabel
					? "That's from your purchases, rent and bills left out. You could pick another range if it feels off."
					: "So Moosa can tell a usual day from a heavier one. Ranges only, never exact numbers."
			}
			progress={step.progress}
			onBack={step.goBack}
			onSkip={() => step.goNext()}
			primary={{
				label:
					guessLabel && choice === guess ? "Yes, that's right" : "Continue",
				onPress: save,
				disabled: !choice,
				loading: step.saving,
			}}
			error={step.error}
		>
			{TYPICAL_SPENDING_OPTIONS.map((o) => (
				<OptionRow
					key={o.key}
					label={o.label}
					hint={o.key === guess ? "From your purchases" : undefined}
					selected={choice === o.key}
					onPress={() => setChoice(o.key)}
				/>
			))}
		</StepScreen>
	);
}
