// Background service worker: talks to the Moosa API and keeps the per-tab
// cooldown (chrome.storage.session, cleared when the browser closes).

import { createPurchaseCheck, sendReflection } from "./api/client";
import { COOLDOWN_MS } from "./config";
import type { CooldownReply, Message, PurchaseCheckReply } from "./messages";
import { getSettings } from "./settings";

const cooldownKey = (tabId: number) => `cooldown:${tabId}`;

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
	const message = raw as Message;
	const tabId = sender.tab?.id;
	handle(message, tabId).then(sendResponse, (error: unknown) =>
		sendResponse({ ok: false, error: String(error) }),
	);
	return true; // keep the channel open for the async reply
});

async function handle(message: Message, tabId: number | undefined) {
	switch (message.type) {
		case "purchase-check": {
			const settings = await getSettings();
			try {
				const data = await createPurchaseCheck(settings, message.body);
				return { ok: true, data } satisfies PurchaseCheckReply;
			} catch (error) {
				return { ok: false, error: String(error) } satisfies PurchaseCheckReply;
			}
		}
		case "reflection": {
			const settings = await getSettings();
			await sendReflection(settings, message.id, message.body);
			return { ok: true };
		}
		case "cooldown-get": {
			if (tabId === undefined) return { until: 0 } satisfies CooldownReply;
			const key = cooldownKey(tabId);
			const stored = await chrome.storage.session.get(key);
			return { until: Number(stored[key] ?? 0) } satisfies CooldownReply;
		}
		case "cooldown-start": {
			if (tabId === undefined) return { until: 0 } satisfies CooldownReply;
			const until = Date.now() + COOLDOWN_MS;
			await chrome.storage.session.set({ [cooldownKey(tabId)]: until });
			return { until } satisfies CooldownReply;
		}
	}
}

chrome.tabs.onRemoved.addListener((tabId) => {
	void chrome.storage.session.remove(cooldownKey(tabId));
});
