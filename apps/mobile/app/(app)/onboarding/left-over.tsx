import { LEFT_OVER_OPTIONS, type LeftOver } from "@moosa/shared";
import { useState } from "react";
import { OptionRow } from "@/components/onboarding/OptionRow";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { useOnboarding, useStep } from "@/lib/onboarding/store";

export default function LeftOverStep() {
	const { answers, setAnswers } = useOnboarding();
	const step = useStep("left_over");
	const [choice, setChoice] = useState<LeftOver | null>(answers.leftOver);

	async function save() {
		if (!choice) return;
		setAnswers({ leftOver: choice });
		await step.goNext({ leftOver: choice });
	}

	return (
		<StepScreen
			title="At the end of a usual month, you're…"
			why="Moosa asks this instead of your income, so its suggestions fit your month. You could skip it."
			progress={step.progress}
			onBack={step.goBack}
			onSkip={() => step.goNext()}
			primary={{
				label: "Continue",
				onPress: save,
				disabled: !choice,
				loading: step.saving,
			}}
			error={step.error}
		>
			{LEFT_OVER_OPTIONS.map((o) => (
				<OptionRow
					key={o.key}
					label={o.label}
					selected={choice === o.key}
					onPress={() => setChoice(o.key)}
				/>
			))}
		</StepScreen>
	);
}
