import type { PrivacySettings, PrivacySettingsUpdate } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

export const privacyKey = ["settings", "privacy"] as const;

export function usePrivacySettings() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...privacyKey, userId],
		queryFn: () => parseResponse(api.api.settings.privacy.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** Saves a switch at once and shows it moved; a failed save puts it back. */
export function useSavePrivacySettings() {
	const client = useQueryClient();
	const { data: session } = authClient.useSession();
	const key = [...privacyKey, session?.user.id];
	return useMutation({
		mutationFn: (json: PrivacySettingsUpdate) =>
			parseResponse(api.api.settings.privacy.$put({ json })),
		onMutate: async (next) => {
			await client.cancelQueries({ queryKey: key });
			const before = client.getQueryData<PrivacySettings>(key);
			if (before) client.setQueryData(key, { ...before, ...next });
			return { before };
		},
		onError: (_error, _next, context) => {
			if (context?.before) client.setQueryData(key, context.before);
		},
		onSuccess: (saved) => client.setQueryData(key, saved),
	});
}
