import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { localDate } from "./display";
import { todayCache } from "./today-cache-device";

// Every review query starts with this key. After anything that changes a
// day's purchases (an injected notification, a reset to seed) call
// `queryClient.invalidateQueries({ queryKey: reviewKey })`.
export const reviewKey = ["review"] as const;

export const REVIEW_DAYS = ["Yesterday", "Today"] as const;
export type ReviewDay = (typeof REVIEW_DAYS)[number];

export { dayFrom } from "./today-day";

export function useReviewToday() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	const today = localDate(new Date());
	return useQuery({
		queryKey: [...reviewKey, userId, "today", today],
		queryFn: async () => {
			const data = await parseResponse(
				api.api.review.today.$get({ query: { date: today } }),
			);
			if (userId !== undefined) todayCache.write(userId, data);
			return data;
		},
		initialData: () => (userId ? todayCache.read(userId, today) : undefined),
		initialDataUpdatedAt: 0,
		enabled: userId !== undefined,
		retry: 1,
	});
}
