import { useDotwireClient } from "@dotwire/react";
import type { MoosaAction } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { checkinKey } from "./checkin";
import { goalsKey } from "./goals";
import { type RefreshKey, scheduleRefresh } from "./inbox";
import { knowsKey } from "./knows";
import { moneyKey } from "./money";
import { useInboxId } from "./moosa";
import { patternsKey } from "./patterns-data";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";

export const REFRESH_KEYS: Record<RefreshKey, readonly string[]> = {
	goals: goalsKey,
	review: reviewKey,
	transactions: transactionsKey,
	patterns: patternsKey,
	money: moneyKey,
	knows: knowsKey,
	checkin: checkinKey,
};

export function useDoAction(): (action: MoosaAction) => Promise<void> {
	const client = useDotwireClient();
	const inbox = useInboxId().data;
	const queryClient = useQueryClient();
	return async (action) => {
		if (!client || !inbox) throw new Error("Moosa is not ready yet.");
		await client.sendMessage(inbox, JSON.stringify({ type: "do", action }));
		scheduleRefresh(action.type, (k) =>
			queryClient.invalidateQueries({ queryKey: REFRESH_KEYS[k] }),
		);
	};
}
