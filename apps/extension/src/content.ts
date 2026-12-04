// Content script: waits for a checkout-intent click on a shop page, pauses it
// with the MoosPause overlay, then replays the click if the user continues.
// Until such a click happens it reads nothing from the page.

import type {
	Money,
	PurchaseCheckRequest,
	PurchaseCheckResponse,
} from "./api/types";
import {
	API_TIMEOUT_MS,
	COOLDOWN_MS,
	MAX_REASON_LENGTH,
	TRIGGER_STAGES,
} from "./config";
import { findIntent, type Intent, isShopPage } from "./detect";
import { extractContext } from "./extract";
import { type CooldownReply, type PurchaseCheckReply, send } from "./messages";
import { isOverlayOpen, openOverlay } from "./overlay";
import { DEFAULT_SETTINGS, getSettings } from "./settings";

let enabled = DEFAULT_SETTINGS.enabled;
let cooldownUntil = 0;
let replaying = false;

getSettings().then((s) => {
	enabled = s.enabled;
});
chrome.storage.onChanged.addListener((changes, area) => {
	if (area === "sync" && changes.enabled)
		enabled = changes.enabled.newValue !== false;
});
send<CooldownReply>({ type: "cooldown-get" })
	.then((r) => {
		cooldownUntil = Math.max(cooldownUntil, r?.until ?? 0);
	})
	.catch(() => {});

// Capture phase on window: we see the click before any shop handler does.
window.addEventListener("click", onClick, true);

function onClick(event: MouseEvent): void {
	if (replaying || !event.isTrusted || !enabled) return;
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey
	)
		return;
	if (
		event
			.composedPath()
			.some((n) => n instanceof Element && n.localName === "moospause-overlay")
	)
		return;

	const intent = findIntent(event);
	if (!intent || !TRIGGER_STAGES[intent.stage]) return;
	if (isOverlayOpen()) {
		event.preventDefault();
		event.stopImmediatePropagation();
		return;
	}
	if (Date.now() < cooldownUntil) return;
	if (!isShopPage()) return;

	event.preventDefault();
	event.stopImmediatePropagation();
	void pause(intent);
}

async function pause(intent: Intent): Promise<void> {
	const context = extractContext();
	const question = askQuestion(context);
	const result = await openOverlay({ question, summary: summarize(context) });

	question.then((res) => {
		// Fallback question: there is no check to attach the reflection to.
		if (!res?.checkId) return;
		// The contract needs a non-empty reason; "Leave it" can be chosen without one.
		const reason = result.reason.slice(0, MAX_REASON_LENGTH);
		if (!reason) return;
		send({
			type: "reflection",
			body: { checkId: res.checkId, reason, decision: result.decision },
		}).catch(() => {});
	});

	if (result.decision === "continued") {
		cooldownUntil = Date.now() + COOLDOWN_MS;
		send({ type: "cooldown-start" }).catch(() => {});
		replay(intent.element);
	}
}

/** The server's question, or null (-> built-in fallback) on error or timeout. */
function askQuestion(
	body: PurchaseCheckRequest,
): Promise<PurchaseCheckResponse | null> {
	const timeout = new Promise<null>((resolve) =>
		setTimeout(() => resolve(null), API_TIMEOUT_MS),
	);
	const request = send<PurchaseCheckReply>({ type: "purchase-check", body })
		.then((reply) => (reply?.ok ? reply.data : null))
		.catch(() => null);
	return Promise.race([request, timeout]);
}

/** Lets the original action go through: re-click, with a navigation fallback for links. */
function replay(el: HTMLElement): void {
	const href =
		el instanceof HTMLAnchorElement &&
		el.href &&
		!/^(javascript:|#)/i.test(el.getAttribute("href") ?? "")
			? el.href
			: null;
	if (!el.isConnected) {
		if (href) location.assign(href);
		return;
	}
	const before = location.href;
	let leaving = false;
	window.addEventListener(
		"pagehide",
		() => {
			leaving = true;
		},
		{ once: true },
	);
	window.addEventListener(
		"beforeunload",
		() => {
			leaving = true;
		},
		{ once: true },
	);

	replaying = true;
	try {
		el.click();
	} finally {
		replaying = false;
	}

	// Some shops ignore synthetic clicks on links; navigate ourselves if nothing happened.
	if (href && el.getAttribute("target") !== "_blank") {
		setTimeout(() => {
			if (!leaving && location.href === before) location.assign(href);
		}, 700);
	}
}

function summarize(ctx: PurchaseCheckRequest): string {
	const money = (m: Money) => {
		const value = Number(m.amount);
		try {
			return value.toLocaleString(m.currency === "HUF" ? "hu-HU" : "en", {
				style: "currency",
				currency: m.currency,
				maximumFractionDigits: m.currency === "HUF" ? 0 : 2,
			});
		} catch {
			return `${m.amount} ${m.currency}`;
		}
	};
	const first = ctx.items[0];
	if (!first) return ctx.total ? `Total ${money(ctx.total)}` : "";
	const what =
		ctx.items.length > 1
			? `${first.name} + ${ctx.items.length - 1} more`
			: first.name;
	const price = ctx.total ?? (ctx.items.length === 1 ? first.price : null);
	return price ? `${what} · ${money(price)}` : what;
}
