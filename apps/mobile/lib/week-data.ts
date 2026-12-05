import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { parseResponse } from "hono/client";
import { useCallback } from "react";
import { api } from "./api";
import { authClient } from "./auth-client";
import { reviewKey } from "./review";
import type { WeekAnswer, WeekAnswers } from "./week";
import { createWeekStore } from "./week-store";

/** The check-in answers on this phone, in secure-store (`lib/week-store.ts`). */
export const weekStore = createWeekStore(SecureStore);

/**
 * Score and tier for each day from `from` to `to` ("YYYY-MM-DD"), oldest
 * first. Keyed under `reviewKey`, so invalidating the review refreshes it too.
 */
export function useReviewRange(from: string, to: string) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...reviewKey, userId, "range", from, to],
		queryFn: () =>
			parseResponse(api.api.review.range.$get({ query: { from, to } })),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/**
 * The week starting on Monday `start`, summed up for the check-in. With
 * `frozen` the query stops fetching (it is disabled), so invalidating the
 * review after Adjust or Drop doesn't reload 28 days and reword the week for
 * figures the screen no longer shows; it stays marked stale, so the next
 * visit loads it fresh.
 */
export function useReviewWeek(
	start: string,
	{ frozen = false }: { frozen?: boolean } = {},
) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...reviewKey, userId, "week", start],
		queryFn: () =>
			parseResponse(api.api.review.week.$get({ query: { start } })),
		enabled: userId !== undefined && !frozen,
		retry: 1,
	});
}

export const weekAnswersKey = ["week-answers"] as const;

// One empty object, so a hook that has not read the store yet stays stable.
const NO_ANSWERS: WeekAnswers = {};

/**
 * The check-in answers kept on this phone for the week starting `start`.
 * `setAnswer` updates the cached answers first and then the store, so Today
 * and the check-in agree at once; `null` takes an answer back.
 */
export function useWeekAnswers(start: string) {
	const queryClient = useQueryClient();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const query = useQuery({
		queryKey: [...weekAnswersKey, userId, start],
		queryFn: () => weekStore.read(userId ?? "", start),
		enabled: userId !== undefined,
		staleTime: Number.POSITIVE_INFINITY,
	});

	const setAnswer = useCallback(
		(goalId: string, answer: WeekAnswer | null) => {
			if (userId === undefined) return;
			const key = [...weekAnswersKey, userId, start];
			// A refresh already reading the store would land the older answers
			// over this one: drop it (synchronously, before the cache is set).
			// Reads started later wait for this write in the store's queue.
			void queryClient.cancelQueries({ queryKey: key, exact: true });
			// Read the cache, not a render's copy, so two answers in a row both stay.
			const next: WeekAnswers = {
				...(queryClient.getQueryData<WeekAnswers>(key) ?? {}),
			};
			if (answer === null) delete next[goalId];
			else next[goalId] = answer;
			queryClient.setQueryData(key, next);
			void weekStore.write(userId, start, next);
		},
		[queryClient, userId, start],
	);

	return {
		answers: query.data ?? NO_ANSWERS,
		ready: query.data !== undefined,
		setAnswer,
	};
}
