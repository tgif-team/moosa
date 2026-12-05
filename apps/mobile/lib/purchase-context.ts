import type { PurchaseContextKind } from "@moosa/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import {
	applyAnswer,
	applyAnswerToToday,
	isDayReview,
	isTodayReview,
} from "./day-card";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

export type ContextSave = {
	id: string;
	kind?: PurchaseContextKind;
	note?: string | null;
	source: "card" | "transaction";
};

/**
 * Saves the answer to "What was going on?" (#65). The save comes back with
 * the day's new score (#102), which is written over the cached day at once,
 * so the hero moves with the tap. The review and the purchase are then
 * fetched again for everything else (the breakdown, the insight).
 */
export function useSaveContext() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: ({ id, ...json }: ContextSave) =>
			parseResponse(
				api.api.transactions[":id"].context.$put({ param: { id }, json }),
			),
		onSuccess: (saved) => {
			client.setQueriesData(
				{ queryKey: reviewKey },
				(cached: unknown): unknown =>
					isDayReview(cached)
						? applyAnswer(cached, saved)
						: isTodayReview(cached)
							? applyAnswerToToday(cached, saved)
							: cached,
			);
			return Promise.all([
				client.invalidateQueries({ queryKey: reviewKey }),
				client.invalidateQueries({ queryKey: transactionsKey }),
			]);
		},
	});
}

/**
 * Removes a saved answer from a purchase (the chat can add one up to 7 days
 * back; the purchase screen lets it be taken off again). Refreshes the same
 * things a save does.
 */
export function useRemoveContext() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (id: string) =>
			parseResponse(
				api.api.transactions[":id"].context.$delete({ param: { id } }),
			),
		onSuccess: (saved) => {
			client.setQueriesData(
				{ queryKey: reviewKey },
				(cached: unknown): unknown =>
					isDayReview(cached) ? applyAnswer(cached, saved) : cached,
			);
			return Promise.all([
				client.invalidateQueries({ queryKey: reviewKey }),
				client.invalidateQueries({ queryKey: transactionsKey }),
			]);
		},
	});
}
