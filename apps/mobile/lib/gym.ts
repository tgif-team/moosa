import type { GymAnswer, GymWeek, WorkoutToday } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { reviewKey } from "./review";

// The gym (#145): "Trained today" on Today, and the weekly question that
// arrives as a push on Sunday evening and opens the answer sheet.

export const workoutTodayKey = ["workout-today"] as const;
export const gymWeekKey = ["gym-week"] as const;

export function useWorkoutToday() {
	return useQuery({
		queryKey: workoutTodayKey,
		queryFn: () => parseResponse(api.api.workouts.today.$get()),
	});
}

/**
 * Marks or unmarks today as a training day. The tap shows at once; a failed
 * save puts it back. The day's score is fetched again either way.
 */
export function useSetTrained() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (trained: boolean) =>
			parseResponse(
				trained
					? api.api.workouts.today.$put()
					: api.api.workouts.today.$delete(),
			),
		onMutate: async (trained) => {
			await client.cancelQueries({ queryKey: workoutTodayKey });
			const before = client.getQueryData<WorkoutToday>(workoutTodayKey);
			if (before)
				client.setQueryData<WorkoutToday>(workoutTodayKey, {
					...before,
					trained: trained ? "user" : null,
				});
			return { before };
		},
		onError: (_e, _v, ctx) => {
			if (ctx?.before) client.setQueryData(workoutTodayKey, ctx.before);
		},
		onSuccess: (data) => {
			client.setQueryData(workoutTodayKey, data);
			void client.invalidateQueries({ queryKey: reviewKey });
		},
	});
}

export function useGymWeek(week: string | undefined) {
	return useQuery({
		queryKey: [...gymWeekKey, week ?? "latest"],
		queryFn: () =>
			parseResponse(api.api.gym.week.$get({ query: week ? { week } : {} })),
	});
}

export function useAnswerGymWeek() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (json: { week?: string; answer: GymAnswer }) =>
			parseResponse(api.api.gym.week.$put({ json })),
		onSuccess: (data: GymWeek) => {
			void client.invalidateQueries({ queryKey: gymWeekKey });
			return data;
		},
	});
}

/** Demo only: asks this week's gym question now, as Sunday's push would. */
export function useDemoGym() {
	return useMutation({
		mutationFn: (json: { inSeconds?: number; primeStreak?: boolean }) =>
			parseResponse(api.api.demo.gym.$post({ json })),
	});
}
