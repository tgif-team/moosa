import type { PatternGoalInput, PatternVerdictInput } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { daysKey } from "./days-data";
import { goalsKey } from "./goals";
import { knowsKey } from "./knows";
import { reviewKey } from "./review";

// Data for the Patterns tab (#68). Every patterns query starts with this
// key: after an answer, or a goal saved from a pattern, call
// `queryClient.invalidateQueries({ queryKey: patternsKey })`.
export const patternsKey = ["patterns"] as const;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

/** The patterns Moosa found, most costly first; `learning` while too early. */
export function usePatterns() {
	const userId = useUserId();
	return useQuery({
		// Keyed by user, so signing in as someone else never shows cached ones.
		queryKey: [...patternsKey, userId],
		queryFn: () => parseResponse(api.api.patterns.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/**
 * A Swap goal drafted from a pattern, for "Yes, help me" and "Tweak it
 * first". Nothing is saved: the answer is kept only with the goal.
 */
export function usePatternDraft(id: string) {
	const userId = useUserId();
	return useQuery({
		queryKey: [...patternsKey, userId, id, "draft"],
		queryFn: () =>
			parseResponse(api.api.patterns[":id"].draft.$get({ param: { id } })),
		enabled: userId !== undefined,
		retry: 1,
		// The words someone is editing never change under them.
		staleTime: Number.POSITIVE_INFINITY,
	});
}

/**
 * "Fine for me" takes the whole category off the list; "none" takes that
 * answer back. The list refreshes either way, and the mutation stays busy
 * until it has, so the pattern has left (or come back) when it settles. The
 * answer also changes the score (#144) and what Moosa knows, so those refresh
 * too.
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
		onSettled: () => {
			void queryClient.invalidateQueries({ queryKey: reviewKey });
			void queryClient.invalidateQueries({ queryKey: knowsKey });
			void queryClient.invalidateQueries({ queryKey: daysKey });
			return queryClient.invalidateQueries({ queryKey: patternsKey });
		},
	});
}

/** Saves the goal and the Yes or Tweak that led to it, together. */
export function useSavePatternGoal() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ id, ...json }: PatternGoalInput & { id: string }) =>
			parseResponse(
				api.api.patterns[":id"].goal.$post({ param: { id }, json }),
			),
		onSettled: () => {
			// A new goal feeds the score, and covers the pattern on the tab.
			void queryClient.invalidateQueries({ queryKey: reviewKey });
			void queryClient.invalidateQueries({ queryKey: patternsKey });
			// Returned, so the mutation stays pending until the goals have it.
			return queryClient.invalidateQueries({ queryKey: goalsKey });
		},
	});
}
