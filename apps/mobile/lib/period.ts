// The money screen's data (#238): one period's summary, then its sentence.
import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { moneyKey } from "./money";
import type { Period } from "./period-dates";

const useUser = () => authClient.useSession().data?.user.id;

export function usePeriod(p: Period) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "period", userId, p.unit, p.from, p.to],
		queryFn: () =>
			parseResponse(
				api.api.period.$get({
					query: { from: p.from, to: p.to, unit: p.unit },
				}),
			),
		enabled: userId !== undefined,
		// Stepping ‹ › keeps the last period on screen until the next is in.
		placeholderData: (previous) => previous,
	});
}

/** The AI-written sentence; arrives after the numbers, never holds them up. */
export function usePeriodStory(p: Period, ready: boolean) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "period-story", userId, p.unit, p.from, p.to],
		queryFn: () =>
			parseResponse(
				api.api.period.story.$get({
					query: { from: p.from, to: p.to, unit: p.unit },
				}),
			),
		enabled: userId !== undefined && ready,
		staleTime: 5 * 60_000,
	});
}
