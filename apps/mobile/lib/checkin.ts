import type { CheckinResponse, PutCheckin } from "@moosa/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { reviewKey } from "./review";

/**
 * The morning check-in (#66): how a day felt. It never moves the score;
 * after a save the day is fetched again so its insight can reflect it.
 */
export const checkinKey = ["checkin"] as const;

export function useCheckin(date: string) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...checkinKey, userId, date],
		queryFn: () => parseResponse(api.api.checkin.$get({ query: { date } })),
		enabled: userId !== undefined,
		retry: 1,
	});
}

export function useSaveCheckin(date: string) {
	const client = useQueryClient();
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useMutation({
		mutationFn: (json: PutCheckin) =>
			parseResponse(api.api.checkin.$put({ query: { date }, json })),
		onSuccess: (saved: CheckinResponse) => {
			client.setQueryData([...checkinKey, userId, date], saved);
			// The day's insight is rewritten with the check-in; the score is not.
			return client.invalidateQueries({ queryKey: reviewKey });
		},
	});
}
