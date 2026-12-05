import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { localDate } from "./display";
import type { DaySelection } from "./week";

// Every review query starts with this key. After anything that changes a
// day's purchases (an injected notification, a reset to seed) call
// `queryClient.invalidateQueries({ queryKey: reviewKey })`.
export const reviewKey = ["review"] as const;

export const REVIEW_DAYS = ["Yesterday", "Today"] as const;
export type ReviewDay = (typeof REVIEW_DAYS)[number];

export function useReview(selection: DaySelection) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	// Yesterday is the server's default day. Today is a partial day, recomputed
	// as purchases arrive, and needs its date spelled out; so does an older day
	// picked from the week.
	const date =
		selection === "Yesterday"
			? undefined
			: selection === "Today"
				? localDate(new Date())
				: selection;
	return useQuery({
		queryKey: [...reviewKey, userId, date ?? "yesterday"],
		queryFn: () =>
			parseResponse(api.api.review.$get({ query: date ? { date } : {} })),
		enabled: userId !== undefined,
		retry: 1,
	});
}
