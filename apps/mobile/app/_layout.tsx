import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useRef } from "react";
import { authClient } from "@/lib/auth-client";

const queryClient = new QueryClient();

export default function RootLayout() {
	const { data: session, isPending } = authClient.useSession();

	const loaded = useRef(false);
	if (!isPending) loaded.current = true;
	if (!loaded.current) return null;

	return (
		<QueryClientProvider client={queryClient}>
			<Stack screenOptions={{ headerShown: false }}>
				<Stack.Protected guard={!session}>
					<Stack.Screen name="login" />
					<Stack.Screen name="register" />
				</Stack.Protected>
				<Stack.Protected guard={!!session}>
					<Stack.Screen name="(app)" />
				</Stack.Protected>
			</Stack>
		</QueryClientProvider>
	);
}
