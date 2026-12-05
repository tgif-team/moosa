// Messages between the content script (shop page) and the background worker.

import type {
	Decision,
	PurchaseCheckRequest,
	PurchaseCheckResponse,
} from "./api/types";

export type PauseOutcome = {
	checkId?: string;
	check?: PurchaseCheckRequest;
	reason: string;
	decision: Decision;
};

export type Message =
	| { type: "purchase-check"; body: PurchaseCheckRequest }
	| { type: "reflection"; body: PauseOutcome }
	| { type: "cooldown-get" }
	| { type: "cooldown-start" };

export type PurchaseCheckReply =
	| { ok: true; data: PurchaseCheckResponse }
	| { ok: false; error: string };

export type CooldownReply = { until: number };

export function send<T>(message: Message): Promise<T> {
	return chrome.runtime.sendMessage(message) as Promise<T>;
}
