import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { useCallback } from "react";
import { api } from "./api";
import { authClient } from "./auth-client";
import { reviewKey } from "./review";
import type { WeekAnswer, WeekAnswers } from "./week";
import { readWeekAnswers, writeWeekAnswers } from "./week-store";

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

/** The week starting on Monday `start`, summed up for the check-in. */
export function useReviewWeek(start: string) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...reviewKey, userId, "week", start],
		queryFn: () =>
			parseResponse(api.api.review.week.$get({ query: { start } })),
		enabled: userId !== undefined,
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
		queryFn: () => readWeekAnswers(userId ?? "", start),
		enabled: userId !== undefined,
		staleTime: Number.POSITIVE_INFINITY,
	});

	const setAnswer = useCallback(
		(goalId: string, answer: WeekAnswer | null) => {
			if (userId === undefined) return;
			const key = [...weekAnswersKey, userId, start];
			// Read the cache, not a render's copy, so two answers in a row both stay.
			const next: WeekAnswers = {
				...(queryClient.getQueryData<WeekAnswers>(key) ?? {}),
			};
			if (answer === null) delete next[goalId];
			else next[goalId] = answer;
			queryClient.setQueryData(key, next);
			void writeWeekAnswers(userId, start, next);
		},
		[queryClient, userId, start],
	);

	return {
		answers: query.data ?? NO_ANSWERS,
		ready: query.data !== undefined,
		setAnswer,
	};
}
