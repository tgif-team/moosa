import { useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Field } from "@/components/onboarding/Field";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Text } from "@/components/ui";
import { parseAmount, useBalance, useSetBalance } from "@/lib/balance";
import { useStep } from "@/lib/onboarding/store";
import { space } from "@/lib/theme";

// Your balance, once (#270): right after the bank step. When the bank gave a
// balance there is nothing to ask, so the step steps aside by itself.
export default function BalanceStep() {
	const step = useStep("balance");
	const balance = useBalance();
	const save = useSetBalance();
	const [draft, setDraft] = useState("");
	const amount = parseAmount(draft);
	const skipped = useRef(false);

	useEffect(() => {
		if (skipped.current || balance.data?.source !== "bank") return;
		skipped.current = true;
		void step.goNext();
	}, [balance.data?.source, step]);

	async function next() {
		if (amount === null) return;
		try {
			await save.mutateAsync(amount);
		} catch {
			step.setError("That didn't save. Check your connection and try again.");
			return;
		}
		await step.goNext();
	}

	return (
		<StepScreen
			title="How much is in your account now?"
			why="Say it once. Moosa keeps it live from every payment after this, so it can tell you what's safe to spend each day."
			progress={step.progress}
			onBack={step.goBack}
			onSkip={() => step.goNext()}
			primary={{
				label: "Continue",
				onPress: next,
				disabled: amount === null,
				loading: save.isPending || step.saving,
			}}
			error={step.error}
		>
			<View style={styles.body}>
				<Field
					label="Your balance (Ft)"
					value={draft}
					onChangeText={(t) => {
						step.setError(null);
						setDraft(t);
					}}
					keyboardType="numbers-and-punctuation"
					returnKeyType="done"
					onSubmitEditing={next}
					placeholder="e.g. 22 488"
					autoFocus
				/>
				<Text variant="label">
					The number your bank app shows. Only you and Moosa's sums see it.
				</Text>
			</View>
		</StepScreen>
	);
}

const styles = StyleSheet.create({
	body: { gap: space.sm },
});
