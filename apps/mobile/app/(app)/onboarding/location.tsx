import { useState } from "react";
import { StyleSheet } from "react-native";
import { StepScreen } from "@/components/onboarding/StepScreen";
import { Text } from "@/components/ui";
import { useLocationSwitch } from "@/lib/location";
import { locationCopy } from "@/lib/location-core";
import { useStep } from "@/lib/onboarding/store";

export default function LocationStep() {
	const step = useStep("location");
	const { setOn, denied } = useLocationSwitch();
	const [asking, setAsking] = useState(false);

	async function allow() {
		if (asking) return;
		setAsking(true);
		try {
			// Asked only now, after the user tapped and read why.
			if (await setOn(true)) await step.goNext();
		} finally {
			setAsking(false);
		}
	}

	const primary = denied
		? {
				label: "Continue",
				onPress: () => void step.goNext(),
				loading: step.saving,
			}
		: {
				label: "Allow location",
				onPress: () => void allow(),
				loading: asking || step.saving,
			};

	return (
		<StepScreen
			scene={2}
			centered
			icon="location.fill"
			title="Use your location"
			why="So Moosa can name a cheaper place nearby. It's never stored."
			progress={step.progress}
			onBack={step.goBack}
			onSkip={
				denied
					? undefined
					: () => {
							if (!asking && !step.saving) void step.goNext();
						}
			}
			primary={primary}
			error={step.error}
		>
			{denied ? (
				<Text variant="body" tone="muted" style={styles.center}>
					{locationCopy.deniedStep}
				</Text>
			) : null}
		</StepScreen>
	);
}

const styles = StyleSheet.create({
	center: { textAlign: "center" },
});
