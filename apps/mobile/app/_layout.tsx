import {
	focusManager,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useRef } from "react";
import { AppState, LogBox, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { authClient } from "@/lib/auth-client";

LogBox.ignoreLogs(["ImageBackground is deprecated"]);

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

	const loaded = useRef(false);
	if (!isPending) loaded.current = true;
	if (!loaded.current) return null;

	return (
		<GestureHandlerRootView style={styles.root}>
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
		</GestureHandlerRootView>
	);
}

const styles = StyleSheet.create({ root: { flex: 1 } });
