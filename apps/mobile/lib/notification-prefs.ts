import type { NotificationPrefs } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

// The push switches in Settings, kept on the server.

const prefsKey = ["push-preferences"] as const;

export function useNotificationPrefs() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...prefsKey, userId],
		queryFn: () => parseResponse(api.api["push-token"].preferences.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** Saves the switches and shows them moved; a failed save puts them back. */
export function useSaveNotificationPrefs() {
	const client = useQueryClient();
	const { data: session } = authClient.useSession();
	const key = [...prefsKey, session?.user.id];
	return useMutation({
		mutationFn: (json: NotificationPrefs) =>
			parseResponse(api.api["push-token"].preferences.$put({ json })),
		// One save at a time, so two quick taps reach the server in order.
		scope: { id: "push-preferences" },
		onMutate: async (next) => {
			await client.cancelQueries({ queryKey: key });
			const before = client.getQueryData<NotificationPrefs>(key);
			client.setQueryData(key, next);
			return { before };
		},
		onError: (_error, _next, context) => {
			if (context?.before) client.setQueryData(key, context.before);
		},
		onSettled: () => client.invalidateQueries({ queryKey: key }),
	});
}
