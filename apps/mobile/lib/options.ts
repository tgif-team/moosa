import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { currentPosition } from "./location";

/**
 * Places for one category, picked from where the phone is now when the
 * location switch allows it. Nothing is kept once the screen closes.
 */
export function usePlaceOptions(category: string, messageId?: string) {
	const { data: session } = authClient.useSession();
	const userId = session?.user.id;
	return useQuery({
		queryKey: ["place-options", userId, category, messageId],
		queryFn: async () => {
			const position = await currentPosition();
			const { options } = await parseResponse(
				api.api.moosa.options.$post({
					json: position ? { category, position } : { category },
				}),
			);
			return { options, located: position !== null };
		},
		enabled: userId !== undefined && category !== "",
		gcTime: 0,
		retry: 1,
	});
}
