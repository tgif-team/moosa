import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";

// "Delete my data" (#120): GET, POST and DELETE /api/account/deletion.

const deletionKey = (userId: string | undefined) =>
	["account-deletion", userId] as const;

/** Whether this account is waiting to be deleted, and when. */
export function useAccountDeletion() {
	const userId = authClient.useSession().data?.user.id;
	return useQuery({
		queryKey: deletionKey(userId),
		queryFn: () => parseResponse(api.api.account.deletion.$get()),
		enabled: Boolean(userId),
		retry: 1,
	});
}

/** Asks for the deletion; the server signs this account out everywhere. */
export function useRequestDeletion() {
	return useMutation({
		mutationFn: () => parseResponse(api.api.account.deletion.$post()),
	});
}

/** Undo while the deletion waits. */
export function useKeepAccount() {
	const queryClient = useQueryClient();
	const userId = authClient.useSession().data?.user.id;
	return useMutation({
		mutationFn: () => parseResponse(api.api.account.deletion.$delete()),
		onSuccess: () =>
			queryClient.setQueryData(deletionKey(userId), { deletion: null }),
	});
}
