import { DotwireProvider } from "@dotwire/react";
import { Stack } from "expo-router";
import { parseResponse } from "hono/client";
import { api } from "@/lib/api";
import { DOTWIRE_URL } from "@/lib/config";

const dotwireOptions = {
	baseUrl: DOTWIRE_URL,
	getAccessToken: async () =>
		(await parseResponse(api.api.chat.token.$get())).token,
};

export default function AppLayout() {
	return (
		<DotwireProvider options={dotwireOptions}>
			<Stack screenOptions={{ headerShown: false }} />
		</DotwireProvider>
	);
}
