import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { useMemo } from "react";
import { api } from "./api";
import { authClient } from "./auth-client";
import { type DeckItem, type DeckScope, deckItems, inScope } from "./deck";
import { localDate } from "./display";
import { useAsks, useMoneyQuestions } from "./money";
import { useReviewToday } from "./review";
import { dateOf } from "./week";

// The deck's data (#265): today's and yesterday's score questions from the
// review, "Who's this?" from /money/ask, older purchases from /deck/older.
// Each answer goes through the hook that already owns it (useSaveContext,
// useAnswer); the deck keeps its own order on the phone (lib/deck.ts), so
// the refetch after an answer never moves a card.

export const deckKey = ["deck"] as const;

export function useOlder(enabled = true) {
	const userId = authClient.useSession().data?.user.id;
	return useQuery({
		queryKey: [...deckKey, "older", userId],
		queryFn: () => parseResponse(api.api.deck.older.$get()),
		enabled: enabled && userId !== undefined,
		staleTime: 60_000,
	});
}

const dayOf = (iso: string) => localDate(new Date(iso));

/**
 * Every question, in deck order, for a scope. "today" never asks for older
 * purchases, so Today's row does not wait for them.
 */
export function useDeckItems(scope: DeckScope): {
	items: DeckItem[];
	pending: boolean;
	error: boolean;
	retry: () => void;
} {
	const review = useReviewToday();
	const asks = useAsks();
	const meanings = useMoneyQuestions();
	const older = useOlder(scope === "all");
	const today = localDate(new Date());
	const yesterday = dateOf("Yesterday", today);
	const items = useMemo(
		() =>
			inScope(
				deckItems({
					review: review.data,
					today,
					yesterday,
					asks: asks.data ?? [],
					older: older.data?.purchases ?? [],
					meanings: scope === "all" ? (meanings.data ?? []) : [],
					dayOf,
				}),
				scope,
			),
		[
			review.data,
			asks.data,
			older.data,
			meanings.data,
			today,
			yesterday,
			scope,
		],
	);
	const queries = scope === "all" ? [review, asks, older] : [review, asks];
	return {
		items,
		pending: queries.some((q) => q.isPending),
		error: queries.every((q) => q.isError),
		retry: () => {
			for (const q of queries) if (q.isError) q.refetch();
		},
	};
}
