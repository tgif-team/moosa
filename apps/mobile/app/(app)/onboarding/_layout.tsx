import { Stack } from "expo-router";
import { StyleSheet, View } from "react-native";
import { ErrorState, Loading } from "@/components/ui";
import { OnboardingProvider, useOnboarding } from "@/lib/onboarding/store";
import { base, colors, space } from "@/lib/theme";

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

const stackOptions = {
	headerShown: false,
	contentStyle: { backgroundColor: colors.bg },
};

function Steps() {
	const { load, retryLoad } = useOnboarding();
	if (load.status !== "ready") {
		return (
			<View style={[base.screen, styles.center]}>
				{load.status === "error" ? (
					<ErrorState
						message="Moosa couldn't load your answers. Check your connection and try again."
						onRetry={retryLoad}
					/>
				) : (
					<Loading delay={400} />
				)}
			</View>
		);
	}
	return <Stack screenOptions={stackOptions} />;
}

const styles = StyleSheet.create({
	center: { justifyContent: "center", paddingHorizontal: space.xxl },
});
