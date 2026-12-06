import { DotwireProvider } from "@dotwire/react";
import { Stack } from "expo-router";
import { parseResponse } from "hono/client";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { DeletionPending } from "@/components/settings/DeletionPending";
import { ErrorState, Loading } from "@/components/ui";
import { useAccountDeletion } from "@/lib/account-deletion";
import { api } from "@/lib/api";
import { DOTWIRE_URL } from "@/lib/config";
import { usePhoneCalendarResync } from "@/lib/connections-data";
import { useGoals } from "@/lib/goals";
import { usePushRegistration } from "@/lib/moosa";
import { useMoosaOpen } from "@/lib/moosa-open";
import { useNotificationTaps } from "@/lib/notifications";
import { useNudgeNotifications } from "@/lib/nudge-notifications";
import { base, colors, space } from "@/lib/theme";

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
// The Settings pop-ups draw their own glass panel and blur (connections/Sheet):
// the screen underneath stays rendered, and the sheet animates itself in.
const sheetOptions = {
	presentation: "transparentModal",
	animation: "none",
	gestureEnabled: false,
	contentStyle: { backgroundColor: "transparent" },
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
	const anyGoals = (goals.data?.length ?? 0) > 0;

	// "Delete my data" waiting (#120): its own screen, nothing else runs. A
	// failed lookup lets the app open rather than lock everyone out.
	const deletion = useAccountDeletion();
	const pending = deletion.data?.deletion ?? null;
	usePushRegistration(anyGoals && !pending && !deletion.isPending);
	useMoosaOpen(anyGoals && !pending && !deletion.isPending);
	useNotificationTaps(anyGoals && !pending && !deletion.isPending);
	usePhoneCalendarResync(anyGoals && !pending && !deletion.isPending);
	useNudgeNotifications(anyGoals && !pending && !deletion.isPending);

	if (pending) return <DeletionPending deletion={pending} />;

	if (goals.data === undefined || deletion.isPending) {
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
					<Stack.Screen name="options" />
					<Stack.Screen name="group/[id]" />
					<Stack.Screen name="trip/[id]" />
					<Stack.Screen name="pauses" />
					<Stack.Screen name="demo" />
					<Stack.Screen name="settings" options={sheetOptions} />
					<Stack.Screen name="connections" options={sheetOptions} />
					<Stack.Screen name="connection/[source]" options={sheetOptions} />
					<Stack.Screen name="profile/[section]" options={sheetOptions} />
					<Stack.Screen name="moosa" options={sheetOptions} />
					<Stack.Screen name="goals-settings" options={sheetOptions} />
					<Stack.Screen name="pattern-goal" options={sheetOptions} />
					<Stack.Screen name="week" options={sheetOptions} />
					<Stack.Screen name="knows" options={sheetOptions} />
					<Stack.Screen name="privacy" options={sheetOptions} />
					<Stack.Screen name="notifications" options={sheetOptions} />
					<Stack.Screen name="day-patterns" options={sheetOptions} />
					<Stack.Screen name="budget" options={sheetOptions} />
					<Stack.Screen name="balance" options={sheetOptions} />
					<Stack.Screen name="money-panel" options={sheetOptions} />
					<Stack.Screen name="contributor/[key]" options={sheetOptions} />
					<Stack.Screen name="score" options={sheetOptions} />
					<Stack.Screen name="gym-week" options={sheetOptions} />
					<Stack.Screen name="add" options={sheetOptions} />
					<Stack.Screen name="teach" options={sheetOptions} />
					<Stack.Screen name="nudge/[patternId]" options={sheetOptions} />
					<Stack.Screen name="questions" options={sheetOptions} />
					{/* #315: the first open of the day, over Today. */}
					<Stack.Screen
						name="start"
						options={{ presentation: "fullScreenModal", animation: "fade" }}
					/>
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
