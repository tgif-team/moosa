// Sorting your spending (#317): what is still to sort, the one direct save,
// "same for all", the trips and events, and the all-time history.
import type { SortAll, SortSave, SplitWords } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { deckKey } from "./deck-data";
import { keepLogos } from "./feed";
import { moneyKey } from "./money";
import type { Period } from "./period-dates";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

const useUser = () => authClient.useSession().data?.user.id;

export const sortKey = [...moneyKey, "sort"] as const;

export function useToSort(period: Pick<Period, "from" | "to">) {
	const userId = useUser();
	return useQuery({
		queryKey: [...sortKey, "list", userId, period.from, period.to],
		queryFn: async () =>
			keepLogos(
				await parseResponse(
					api.api.sort.$get({ query: { from: period.from, to: period.to } }),
				),
			),
		enabled: userId !== undefined,
		placeholderData: (previous) => previous,
	});
}

export function useSortGroups(enabled = true) {
	const userId = useUser();
	return useQuery({
		queryKey: [...sortKey, "groups", userId],
		queryFn: () => parseResponse(api.api.sort.groups.$get()),
		enabled: userId !== undefined && enabled,
	});
}

export function useHistory(key: string | null | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...sortKey, "history", userId, key],
		queryFn: () =>
			parseResponse(api.api.sort.history.$get({ query: { key: key ?? "" } })),
		enabled: userId !== undefined && Boolean(key),
		retry: false,
	});
}

/** Everything a sorted payment shows up in, fetched again at once. */
function useRefresh() {
	const qc = useQueryClient();
	return () =>
		Promise.all(
			[moneyKey, transactionsKey, deckKey, reviewKey].map((queryKey) =>
				qc.invalidateQueries({ queryKey }),
			),
		);
}

/** One payment's answer, saved directly (no Moosa-inbox round trip). */
export function useSaveSort() {
	const refresh = useRefresh();
	return useMutation({
		mutationFn: ({ id, ...json }: SortSave & { id: string }) =>
			parseResponse(api.api.sort[":id"].$put({ param: { id }, json })),
		onSuccess: refresh,
	});
}

/** "Same for all payments to them" (null forgets it). */
export function useSortAll() {
	const refresh = useRefresh();
	return useMutation({
		mutationFn: ({ id, ...json }: SortAll & { id: string }) =>
			parseResponse(api.api.sort[":id"].all.$post({ param: { id }, json })),
		onSuccess: refresh,
	});
}

/** Reads words about several payments; saves nothing. */
export function useSplitWords() {
	return useMutation({
		mutationFn: (json: SplitWords) =>
			parseResponse(api.api.sort.split.$post({ json })),
	});
}
