import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { answeredPauses } from "./pause-history";
import { reflectionsKey } from "./transactions";

// How many pauses one request asks for: the server's most.
export const PAUSES_LIMIT = 100;

/**
 * Your saved pauses from GET /api/reflections, newest first, without the ones
 * closed before an answer. It shares the reflections key with the transaction
 * detail screen, so invalidating `reflectionsKey` refreshes both. The pure
 * helpers for showing them are in `pause-history.ts`.
 */
export function usePauses() {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: [...reflectionsKey, userId, "history"],
		queryFn: () =>
			parseResponse(
				api.api.reflections.$get({
					query: { limit: String(PAUSES_LIMIT) },
				}),
			),
		enabled: userId !== undefined,
		retry: 1,
		select: (items) => ({
			pauses: answeredPauses(items),
			// A full page means there may be older pauses the list doesn't hold.
			more: items.length >= PAUSES_LIMIT,
		}),
	});
}
