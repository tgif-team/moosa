import { useQuery } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { authClient } from "./auth-client";
import { moneyKey } from "./money";
import { isNotFound } from "./transactions";

const useUser = () => authClient.useSession().data?.user.id;

export function usePayment(transactionId: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "payment", userId, transactionId],
		queryFn: () =>
			parseResponse(
				api.api.money.payment[":transactionId"].$get({
					param: { transactionId: transactionId ?? "" },
				}),
			),
		enabled: userId !== undefined && transactionId !== undefined,
	});
}

export function useSplitOffers() {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "splits", userId],
		queryFn: () => parseResponse(api.api.money.splits.$get()),
		enabled: userId !== undefined,
	});
}

export function useGroup(id: string | undefined) {
	const userId = useUser();
	return useQuery({
		queryKey: [...moneyKey, "group", userId, id],
		queryFn: () =>
			parseResponse(
				api.api.money.groups[":id"].$get({ param: { id: id ?? "" } }),
			),
		enabled: userId !== undefined && id !== undefined,
		retry: (failures, error) => !isNotFound(error) && failures < 1,
	});
}
