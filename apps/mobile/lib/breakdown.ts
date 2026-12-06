import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { reviewKey } from "./review";

/**
 * What would have helped each part of a day's score (#266). Under the
 * review key, so anything that changes a day's purchases refreshes it too.
 */
export function useBreakdown(date: string | undefined) {
	return useQuery({
		queryKey: [...reviewKey, "breakdown", date],
		queryFn: () =>
			parseResponse(
				api.api.breakdown.$get({ query: { date: date as string } }),
			),
		enabled: date !== undefined,
		staleTime: 60_000,
		retry: 1,
	});
}
