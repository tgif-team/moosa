import { DotwireProvider } from "@dotwire/react";
import { Stack } from "expo-router";
import { parseResponse } from "hono/client";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { ErrorState, Loading } from "@/components/ui";
import { api } from "@/lib/api";
import { DOTWIRE_URL } from "@/lib/config";
import { useGoals } from "@/lib/goals";
import { clearPendingGoal } from "@/lib/onboarding/pending-store";
import { base, colors, radius, space } from "@/lib/theme";

const dotwireOptions = {
	baseUrl: DOTWIRE_URL,
	getAccessToken: async () =>
		(await parseResponse(api.api.chat.token.$get())).token,
};

const stackOptions = {
	headerShown: false,
	contentStyle: { backgroundColor: colors.bg },
};

// A connection's details slide up over the Settings list as a native
// sheet with a grabber, as tall as its content.
const sheetOptions = {
	presentation: "formSheet",
	sheetGrabberVisible: true,
	sheetAllowedDetents: "fitToContents",
	sheetCornerRadius: radius.lg,
	contentStyle: { backgroundColor: colors.bg },
} as const;

// The signed-in shell. A user with no goals only sees onboarding; once they
// have one they only see the tabs. Both follow the goals query, so saving the
// first goal (and invalidating `goalsKey`) is all onboarding has to do.
export default function AppLayout() {
	const goals = useGoals();
	// A retry with no data puts the query back to pending, so remember that the
	// first load failed: the message stays put and the button shows the wait.
	const [failed, setFailed] = useState(false);
	if (goals.isError && !failed) setFailed(true);
	// Goal words from before sign-in are only for an account without goals.
	const anyGoals = (goals.data?.length ?? 0) > 0;
	useEffect(() => {
		if (anyGoals) void clearPendingGoal();
	}, [anyGoals]);

	if (goals.data === undefined) {
		return (
			<View style={[base.screen, styles.center]}>
				{failed ? (
					<ErrorState
						message="Moosa couldn't load your goals. Check your connection and try again."
						onRetry={() => goals.refetch()}
						retrying={goals.isFetching}
					/>
				) : (
					<Loading delay={400} />
				)}
			</View>
		);
	}

	const hasGoals = goals.data.length > 0;
	return (
		<DotwireProvider options={dotwireOptions}>
			<Stack screenOptions={stackOptions}>
				<Stack.Protected guard={hasGoals}>
					<Stack.Screen name="(tabs)" />
					<Stack.Screen name="transaction/[id]" />
					<Stack.Screen name="demo" />
					<Stack.Screen name="settings" />
					<Stack.Screen name="connection/[source]" options={sheetOptions} />
				</Stack.Protected>
				<Stack.Protected guard={!hasGoals}>
					<Stack.Screen name="onboarding" />
				</Stack.Protected>
			</Stack>
		</DotwireProvider>
	);
}

const styles = StyleSheet.create({
	center: { justifyContent: "center", paddingHorizontal: space.xxl },
});
