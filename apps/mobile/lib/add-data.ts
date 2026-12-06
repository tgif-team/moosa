import type { CreateManualPurchase } from "@moosa/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { moneyKey } from "./money";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

/**
 * Adds a purchase by hand (#236). Once saved, Today and Money load again in
 * the background so it shows up there; the sheet doesn't wait for that.
 */
export function useAddPurchase() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: (json: CreateManualPurchase) =>
			parseResponse(api.api.transactions.$post({ json })),
		onSuccess: () => {
			void client.invalidateQueries({ queryKey: reviewKey });
			void client.invalidateQueries({ queryKey: transactionsKey });
			void client.invalidateQueries({ queryKey: moneyKey });
		},
	});
}
