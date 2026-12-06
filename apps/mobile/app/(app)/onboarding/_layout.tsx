import { Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { ErrorState, Hero, Loading, OnDark } from "@/components/ui";
import { OnboardingProvider, useOnboarding } from "@/lib/onboarding/store";
import { colors } from "@/lib/theme";

// Onboarding (#12). The app shell shows this route while the user has no
// goals; saving the goals on the last step moves them to the tabs. The step
// order lives in lib/onboarding/flow.ts.
export default function OnboardingLayout() {
	return (
		<OnboardingProvider>
			<Steps />
		</OnboardingProvider>
	);
}

// Every step draws the night sky to its edges: the hero's ink under the
// screens means no light frame shows while one slides over another.
const stackOptions = {
	headerShown: false,
	contentStyle: { backgroundColor: colors.ink },
};

// A pop-up over a step (bank-info), opened as the Settings pop-ups are
// (sheetOptions in app/(app)/_layout.tsx): the step stays rendered behind,
// and GlassSheet draws its own blur and motion.
const sheetOptions = {
	presentation: "transparentModal",
	animation: "none",
	gestureEnabled: false,
	contentStyle: { backgroundColor: "transparent" },
} as const;

function Steps() {
	const { load, retryLoad } = useOnboarding();
	if (load.status !== "ready") {
		return (
			<Hero fill>
				<OnDark.Provider value>
					<View style={styles.center}>
						{load.status === "error" ? (
							<ErrorState
								message="Moosa couldn't load your answers. Check your connection and try again."
								onRetry={retryLoad}
							/>
						) : (
							<Loading delay={400} quiet />
						)}
					</View>
				</OnDark.Provider>
			</Hero>
		);
	}
	return (
		<Stack screenOptions={stackOptions}>
			<Stack.Screen name="bank-info" options={sheetOptions} />
		</Stack>
	);
}

const styles = StyleSheet.create({
	center: { flex: 1, justifyContent: "center" },
});
