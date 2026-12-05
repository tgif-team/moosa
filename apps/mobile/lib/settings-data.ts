import type { CreateGoal, OnboardingUpdate } from "@moosa/shared";
import {
	type QueryClient,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { goalsKey } from "./goals";
import { reviewKey } from "./review";

// Data for the Settings hub (#73): goals, onboarding answers and activities,
// editable after onboarding. Every change refreshes Today, since all of it
// feeds the score.

export const onboardingKey = ["onboarding"] as const;
export const activitiesKey = ["profile", "activities"] as const;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

function refreshToday(queryClient: QueryClient) {
	void queryClient.invalidateQueries({ queryKey: reviewKey });
}

// ---- Onboarding answers ----

export function useOnboardingState() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...onboardingKey, userId],
		queryFn: () => parseResponse(api.api.onboarding.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

export function useSaveOnboarding() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (json: OnboardingUpdate) =>
			parseResponse(api.api.onboarding.$put({ json })),
		onSettled: () => {
			refreshToday(queryClient);
			// Returned, so the mutation stays pending until the fresh data lands.
			return queryClient.invalidateQueries({ queryKey: onboardingKey });
		},
	});
}

// ---- Activities ----

export function useActivities() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...activitiesKey, userId],
		queryFn: () => parseResponse(api.api.profile.activities.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}

export function useSaveActivities() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (json: { chips: string[]; note: string }) =>
			parseResponse(api.api.profile.activities.$put({ json })),
		onSettled: () => {
			refreshToday(queryClient);
			// Returned, so the mutation stays pending until the fresh data lands.
			return queryClient.invalidateQueries({ queryKey: activitiesKey });
		},
	});
}

// ---- Goals ----

function useGoalChange<T>(fn: (input: T) => Promise<unknown>) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: fn,
		onSettled: () => {
			refreshToday(queryClient);
			// Returned, so the mutation stays pending until the fresh data lands.
			return queryClient.invalidateQueries({ queryKey: goalsKey });
		},
	});
}

export function useAddGoal() {
	return useGoalChange((json: CreateGoal) =>
		parseResponse(api.api.goals.$post({ json })),
	);
}

export function useUpdateGoal() {
	return useGoalChange(({ id, goal }: { id: string; goal: CreateGoal }) =>
		parseResponse(api.api.goals[":id"].$patch({ param: { id }, json: goal })),
	);
}

// No guard here: deleting the last goal sends the user back into onboarding,
// so the UI prevents it with canDeleteGoal. The 204 reply has no body.
export function useDeleteGoal() {
	return useGoalChange((id: string) =>
		parseResponse(api.api.goals[":id"].$delete({ param: { id } })),
	);
}

// Drafts only: nothing is saved until a card is added or swapped in.
export function useDraftGoals() {
	return useMutation({
		mutationFn: (text: string) =>
			parseResponse(api.api.goals.draft.$post({ json: { text } })),
	});
}
