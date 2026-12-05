import type { PatternVerdictInput } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

// Data for the Patterns tab (#68). Every patterns query starts with this
// key: after an answer, or a goal saved from a pattern, call
// `queryClient.invalidateQueries({ queryKey: patternsKey })`.
export const patternsKey = ["patterns"] as const;

/** The patterns Moosa found, most costly first; `learning` while too early. */
export function usePatterns() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		// Keyed by user, so signing in as someone else never shows cached ones.
		queryKey: [...patternsKey, userId],
		queryFn: () => parseResponse(api.api.patterns.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/**
 * Saves the answer to a pattern. Yes and Tweak come back with a drafted Swap
 * goal, which is not saved until the app posts it to the goals; Fine comes
 * back with none and takes the whole category off the list.
 */
export function usePatternVerdict() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({
			id,
			verdict,
		}: {
			id: string;
			verdict: PatternVerdictInput["verdict"];
		}) =>
			parseResponse(
				api.api.patterns[":id"].verdict.$post({
					param: { id },
					json: { verdict },
				}),
			),
		// The list always refreshes. Only Fine waits for it, so its button stays
		// busy until the pattern has left; a draft from Yes or Tweak is handed
		// over at once, without waiting for the list.
		onSettled: (_data, _error, { verdict }) => {
			const refreshed = queryClient.invalidateQueries({
				queryKey: patternsKey,
			});
			return verdict === "fine" ? refreshed : undefined;
		},
	});
}
