import type { PurchaseContextKind } from "@moosa/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { parseResponse } from "hono/client";
import { api } from "./api";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

export type ContextSave = {
	id: string;
	kind?: PurchaseContextKind;
	note?: string | null;
	source: "card" | "transaction";
};

/**
 * Saves the answer to "What was going on?" (#65). The day's score can
 * move, so the review and the purchase are fetched again.
 */
export function useSaveContext() {
	const client = useQueryClient();
	return useMutation({
		mutationFn: ({ id, ...json }: ContextSave) =>
			parseResponse(
				api.api.transactions[":id"].context.$put({ param: { id }, json }),
			),
		onSuccess: () =>
			Promise.all([
				client.invalidateQueries({ queryKey: reviewKey }),
				client.invalidateQueries({ queryKey: transactionsKey }),
			]),
	});
}
