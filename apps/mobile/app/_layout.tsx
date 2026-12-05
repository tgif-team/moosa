import {
	focusManager,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect, useRef } from "react";
import { AppState, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { LaunchFrame } from "@/components/ui/LoadingMark";
import { authClient } from "@/lib/auth-client";
import { todayCache } from "@/lib/today-cache-device";

const queryClient = new QueryClient();

// React Query has no idea when a phone app comes back to the foreground, so
// tell it: stale queries (the day's review, goals) then refetch by themselves.
focusManager.setEventListener((handleFocus) => {
	const subscription = AppState.addEventListener("change", (state) =>
		handleFocus(state === "active"),
	);
	return () => subscription.remove();
});

export default function RootLayout() {
	const { data: session, isPending } = authClient.useSession();

	const userId = session?.user.id;
	const previousUserId = useRef(userId);
	useEffect(() => {
		if (previousUserId.current && !userId) todayCache.clear();
		previousUserId.current = userId;
	}, [userId]);

	const loaded = useRef(false);
	if (!isPending) loaded.current = true;

	// Until the session is known the app is not mounted, as before; the launch
	// frame (#174) stands in for the blank frame, then fades out over it.
	return (
		<GestureHandlerRootView style={styles.root}>
			{loaded.current ? (
				<QueryClientProvider client={queryClient}>
					<Stack screenOptions={{ headerShown: false }}>
						<Stack.Protected guard={!session}>
							<Stack.Screen name="welcome" />
							<Stack.Screen name="start" />
							<Stack.Screen name="login" />
							<Stack.Screen name="register" />
						</Stack.Protected>
						{/* Without redirectTo, a signed-out user falls through to the first
					    unguarded route by name length, which is the /ui preview. */}
						<Stack.Protected guard={!!session} redirectTo="/welcome">
							<Stack.Screen name="(app)" />
						</Stack.Protected>
					</Stack>
				</QueryClientProvider>
			) : null}
			<LaunchFrame ready={loaded.current} />
		</GestureHandlerRootView>
	);
}

const styles = StyleSheet.create({ root: { flex: 1 } });
