// The Money feed (#267): months of the thread, search, one item's detail.
import type { FeedFilter, FeedItem, Recategorise } from "@moosa/shared";
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { moneyKey } from "./money";

export const feedKey = [...moneyKey, "feed"] as const;

const useUser = () => authClient.useSession().data?.user.id;

// #308: shop icons come inside the feed's own answers (data: URIs, by the
// shop's website), so a row draws its logo the moment it draws at all: no
// second request, no logo popping in late, and no third party sees the phone.
const icons = new Map<string, string>();

export function keepLogos<T extends { logos?: Record<string, string> }>(
	out: T,
): T {
	for (const [domain, uri] of Object.entries(out.logos ?? {}))
		icons.set(domain, uri);
	return out;
}

type Days = { days?: { items: FeedItem[] }[] };

/**
 * The row the user just tapped, from a feed already loaded (#308): a detail
 * screen draws its name and logo at once instead of after its own load.
 */
export function useSeenItem(id: string | undefined): FeedItem | undefined {
	const qc = useQueryClient();
	if (!id) return undefined;
	for (const [, data] of qc.getQueriesData<Days & { pages?: Days[] }>({
		queryKey: feedKey,
	})) {
		for (const page of data?.pages ?? [data ?? {}])
			for (const day of page.days ?? [])
				for (const item of day.items) if (item.id === id) return item;
	}
	return undefined;
}

/** A known shop's icon, ready to draw; null: initials. */
export const logoFor = (domain: string | null) =>
	(domain && icons.get(domain)) || null;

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
		queryFn: async ({ pageParam }) =>
			keepLogos(
				await parseResponse(api.api.feed.$get({ query: { month: pageParam } })),
			),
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
		queryFn: async () =>
			keepLogos(
				await parseResponse(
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
			),
		enabled: userId !== undefined && on,
		placeholderData: (previous) => previous,
	});
}

export function useFeedDetail(id: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...feedKey, "detail", userId, id],
		queryFn: async () =>
			keepLogos(
				await parseResponse(
					api.api.feed[":id"].$get({ param: { id: id ?? "" } }),
				),
			),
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
