import { useDotwireClient } from "@dotwire/react";
import type { MoosaAction, MoosaResult } from "@moosa/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { checkinKey } from "./checkin";
import { commitmentsKey } from "./commitments";
import { daysKey } from "./days-data";
import { goalsKey } from "./goals";
import {
	doKey,
	type RefreshKey,
	resultFor,
	scheduleRefresh,
	touchedBy,
} from "./inbox";
import { knowsKey } from "./knows";
import { moneyKey, teachCopy } from "./money";
import { useInboxId } from "./moosa";
import { patternsKey } from "./patterns-data";
import { reviewKey } from "./review";
import { transactionsKey } from "./transactions";
import { tripsKey } from "./trips";

export const REFRESH_KEYS: Record<RefreshKey, readonly string[]> = {
	goals: goalsKey,
	review: reviewKey,
	transactions: transactionsKey,
	patterns: patternsKey,
	money: moneyKey,
	knows: knowsKey,
	checkin: checkinKey,
	days: daysKey,
	trips: tripsKey,
	commitments: commitmentsKey,
};

const RESULT_WAIT_MS = 20_000;
const RESULT_POLL_MS = 1_000;

export function useDoAction(): (
	action: MoosaAction,
) => Promise<MoosaResult | null> {
	const client = useDotwireClient();
	const inbox = useInboxId().data;
	const queryClient = useQueryClient();
	return async (action) => {
		if (!client || !inbox) throw new Error("Moosa is not ready yet.");
		const ack = await client.sendMessage(
			inbox,
			JSON.stringify({ type: "do", action }),
			undefined,
			{ idempotencyKey: doKey(action.type, Date.now()) },
		);
		const reload = (k: RefreshKey) =>
			queryClient.invalidateQueries({ queryKey: REFRESH_KEYS[k] });
		scheduleRefresh(action.type, reload);
		for (const end = Date.now() + RESULT_WAIT_MS; Date.now() < end; ) {
			await new Promise((r) => setTimeout(r, RESULT_POLL_MS));
			const page = await client
				.getHistory(inbox, { afterSeq: ack.seq })
				.catch(() => null);
			const result = page ? resultFor(page.messages, ack.seq) : null;
			if (result) {
				if (result.ok) for (const k of touchedBy(action.type)) reload(k);
				return result;
			}
		}
		return null;
	};
}

export function useDoTap() {
	const doAction = useDoAction();
	const pending = useRef(false);
	const [busy, setBusy] = useState<string | null>(null);
	const [failed, setFailed] = useState<string | null>(null);
	const run = async (tap: string, action: MoosaAction) => {
		if (pending.current) return;
		pending.current = true;
		setBusy(tap);
		setFailed(null);
		try {
			const result = await doAction(action);
			if (result && !result.ok) setFailed(result.body);
		} catch {
			setFailed(teachCopy.saveFailed);
		} finally {
			pending.current = false;
			setBusy(null);
		}
	};
	return { run, busy, failed };
}
