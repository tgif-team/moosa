import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

// Data for "Your days" (#239). Patterns answers invalidate `daysKey` too, so
// a day's links to its patterns stay true.
export const daysKey = ["days"] as const;
export const sourceGiftsKey = ["days", "sources"] as const;

function useUserId() {
	const { data: session } = authClient.useSession();
	return session?.user.id;
}

/** The last 14 days, newest first, with the comparisons that link them. */
export function useDays() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...daysKey, userId],
		queryFn: () => parseResponse(api.api.days.$get({ query: { count: "14" } })),
		enabled: userId !== undefined,
		retry: 1,
	});
}

/** What each connection gave Moosa, for Settings. */
export function useSourceGifts() {
	const userId = useUserId();
	return useQuery({
		queryKey: [...sourceGiftsKey, userId],
		queryFn: () => parseResponse(api.api.days.sources.$get()),
		enabled: userId !== undefined,
		retry: 1,
	});
}
