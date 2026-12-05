import { useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { isDayReview, isTodayReview } from "./day-card";
import { localDate, matchPause, previousDate } from "./display";
import { reviewKey } from "./review";

export const transactionsKey = ["transactions"] as const;
export const reflectionsKey = ["reflections"] as const;

/** True when the server answered "no such thing" rather than failing. */
export function isNotFound(error: unknown): boolean {
	return (error as { statusCode?: number } | null)?.statusCode === 404;
}

/** One purchase with the context it happened in. */
export function useTransaction(id: string) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const queryClient = useQueryClient();
	return useQuery({
		queryKey: [...transactionsKey, userId, id],
		queryFn: () =>
			parseResponse(api.api.transactions[":id"].$get({ param: { id } })),
		enabled: userId !== undefined,
		// A purchase that is gone will not come back on a second try.
		retry: (failures, error) => !isNotFound(error) && failures < 1,
		// The Today timeline already holds this purchase and its context, so the
		// screen opens filled in while the request confirms it.
		placeholderData: () => {
			const reviews = queryClient.getQueriesData<unknown>({
				queryKey: reviewKey,
			});
			for (const [, review] of reviews) {
				const timelines = isDayReview(review)
					? [review.timeline]
					: isTodayReview(review)
						? review.days.map((day) => day.timeline)
						: [];
				// The week strip's range and the weekly check-in share this key
				// but carry no timeline, so those are skipped.
				const hit = timelines.flat().find((t) => t.id === id);
				// The answer (#65) arrives with the request; until then it is hidden.
				if (hit) return { ...hit, purchaseContext: null, contextOpen: false };
			}
			return undefined;
		},
	});
}

type Purchase = NonNullable<ReturnType<typeof useTransaction>["data"]>;

/**
 * The MoosPause moment that led to this purchase, or null. It loads the
 * pauses opened that day or the day before (the API filters by when a pause
 * was opened, and one opened just before midnight can be answered after it)
 * and pairs one by the score engine's rule (see `matchPause`).
 */
export function usePauseFor(transaction: Purchase | undefined) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const date = transaction
		? localDate(new Date(transaction.occurredAt))
		: undefined;
	const query = useQuery({
		queryKey: [...reflectionsKey, userId, date],
		queryFn: () =>
			parseResponse(
				api.api.reflections.$get({
					query: { from: date && previousDate(date), to: date },
				}),
			),
		enabled: userId !== undefined && date !== undefined,
		retry: 1,
	});
	return transaction && query.data ? matchPause(transaction, query.data) : null;
}
