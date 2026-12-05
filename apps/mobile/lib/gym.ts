import {
	GYM_PUSH_TYPE,
	type GymAnswer,
	type GymWeek,
	type WorkoutToday,
} from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { parseResponse } from "hono/client";
import { useEffect, useRef } from "react";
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

/** A tap on the weekly gym push opens the answer sheet, once per push. */
export function useGymPushOpen(enabled: boolean) {
	const router = useRouter();
	const last = Notifications.useLastNotificationResponse();
	const handled = useRef<string | null>(null);
	useEffect(() => {
		if (!enabled || !last) return;
		const { identifier, content } = last.notification.request;
		const data = content.data as { type?: unknown; week?: unknown } | null;
		if (data?.type !== GYM_PUSH_TYPE || handled.current === identifier) return;
		handled.current = identifier;
		const week = typeof data.week === "string" ? data.week : undefined;
		router.push(
			week ? { pathname: "/gym-week", params: { week } } : "/gym-week",
		);
	}, [enabled, last, router]);
}

/** Demo only: asks this week's gym question now, as Sunday's push would. */
export function useDemoGym() {
	return useMutation({
		mutationFn: (json: { inSeconds?: number; primeStreak?: boolean }) =>
			parseResponse(api.api.demo.gym.$post({ json })),
	});
}
