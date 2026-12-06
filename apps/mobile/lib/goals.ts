import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

// Every goals query starts with this key, so after saving, editing or deleting
// a goal call `queryClient.invalidateQueries({ queryKey: goalsKey })`. The app
// shell reads the same query to pick between onboarding and the tabs, so the
// user moves on by themselves once the first goal is saved.
export const goalsKey = ["goals"] as const;

export function useGoals() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		// Keyed by user, so signing in as someone else never shows cached goals.
		queryKey: [...goalsKey, userId],
		queryFn: () => parseResponse(api.api.goals.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** #240: where each goal stands this period; refreshed with the goals. */
export function useGoalProgress() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...goalsKey, "progress", userId],
		queryFn: () => parseResponse(api.api.goals.progress.$get()),
		enabled: userId !== undefined,
		retry: 1,
		// A purchase moves a goal: look again on every return to the tab.
		staleTime: 0,
		refetchOnMount: "always",
	});
}
