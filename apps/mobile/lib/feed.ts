// The Money feed (#267): months of the thread, search, one item's detail.
import type { FeedFilter, Recategorise } from "@moosa/shared";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { useEffect, useState } from "react";
import { api } from "./api";
import { authClient } from "./auth-client";
import { API_URL } from "./config";
import { moneyKey } from "./money";

export const feedKey = [...moneyKey, "feed"] as const;

const useUser = () => authClient.useSession().data?.user.id;

/** "2026-12" → "2026-11". */
export function prevMonth(month: string): string {
	const y = Number(month.slice(0, 4));
	const m = Number(month.slice(5, 7));
	return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

/**
 * The thread from `start` back, one month per page, so it reads as one
 * continuous list. Each page knows which months have anything in them.
 */
export function useFeed(start: string) {
	const userId = useUser();
	return useInfiniteQuery({
		queryKey: [...feedKey, userId, start],
		initialPageParam: start,
		queryFn: ({ pageParam }) =>
			parseResponse(api.api.feed.$get({ query: { month: pageParam } })),
		getNextPageParam: (last) => {
			const older = last.months.filter((m) => m < last.month);
			return older[0] ?? undefined;
		},
		enabled: userId !== undefined,
		placeholderData: (previous) => previous,
	});
}

export function useFeedSearch(opts: {
	q: string;
	filter: FeedFilter | null;
	month: string;
	/** A panel's own slice: one category, or a period's dates. */
	category?: string | null;
	from?: string;
	to?: string;
}) {
	const userId = useUser();
	const q = opts.q.trim();
	const on = q.length > 0 || opts.filter !== null || Boolean(opts.category);
	return useQuery({
		queryKey: [
			...feedKey,
			"search",
			userId,
			q,
			opts.filter,
			opts.month,
			opts.category ?? null,
			opts.from ?? null,
			opts.to ?? null,
		],
		queryFn: () =>
			parseResponse(
				api.api.feed.search.$get({
					query: {
						...(q ? { q } : {}),
						...(opts.filter ? { filter: opts.filter } : {}),
						// A filter looks at the month on screen; search, at the year.
						...(opts.filter && !q && !opts.from ? { month: opts.month } : {}),
						...(opts.category ? { category: opts.category } : {}),
						...(opts.from ? { from: opts.from } : {}),
						...(opts.to ? { to: opts.to } : {}),
					},
				}),
			),
		enabled: userId !== undefined && on,
		placeholderData: (previous) => previous,
	});
}

export function useFeedDetail(id: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...feedKey, "detail", userId, id],
		queryFn: () =>
			parseResponse(api.api.feed[":id"].$get({ param: { id: id ?? "" } })),
		enabled: userId !== undefined && id !== undefined,
		retry: false,
	});
}

export function useRecategorise(id: string) {
	const qc = useQueryClient();
	return useMutation({
		mutationFn: (json: Recategorise) =>
			parseResponse(api.api.feed[":id"].category.$put({ param: { id }, json })),
		onSuccess: () => qc.invalidateQueries({ queryKey: moneyKey }),
	});
}

let sessionHeaders: Record<string, string> | null = null;

/**
 * The session for an image request, which can't go through the API client.
 * Read once and kept; null until it is there, so no logo loads unsigned.
 */
export function useLogoHeaders(): Record<string, string> | null {
	const [headers, setHeaders] = useState(sessionHeaders);
	useEffect(() => {
		if (sessionHeaders) return;
		void authClient.getCookie().then((cookie) => {
			sessionHeaders = cookie ? { Cookie: cookie } : {};
			setHeaders(sessionHeaders);
		});
	}, []);
	return headers;
}

/** A known shop's logo, served by our own API (no third party sees the phone). */
export const logoUrl = (domain: string) =>
	`${API_URL}/api/logo/${encodeURIComponent(domain)}`;
