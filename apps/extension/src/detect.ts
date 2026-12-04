// Decides whether a click is a checkout-intent click on a shop page.
// Only reads: the clicked element's label (text / aria-label / value / title),
// its link target, and lightweight shop signals on the page.

import type { Stage } from "./config";

/** Rendered text only (skips hidden elements and script/style content). */
export function visibleText(el: HTMLElement | null | undefined): string {
	// biome-ignore lint/performance/useDomNodeTextContent: we want only what the user can see
	return el?.innerText ?? "";
}

/** Lowercase, strip accents (á -> a), collapse whitespace. */
export function normalize(text: string): string {
	return text
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
}

// Labels longer than this are content, not buttons.
const MAX_LABEL_LENGTH = 60;

// Never a checkout: account pages, info pages, policy links.
const NEGATIVE: RegExp[] = [
	/\bmy orders?\b/,
	/\border (history|status|tracking)\b/,
	/\btrack\b/,
	/\b(shipping|delivery) (and|&) payment\b/,
	/\bpayment (methods?|options|info)\b/,
	/\b(meg)?rendeleseim\b/,
	/\brendeles (kovetese|allapota)\b/,
	/\bszallitas (es|&) fizetes\b/,
	/\bfizetesi (modok|lehetosegek|informaciok)\b/,
	/\bcheck out (our|the|this|these|my|more)\b/,
	/\bcontinue shopping\b/,
	/\bback to\b/,
	/\bvasarlas folytatasa\b/,
	/\bvasarolok\b/,
	/\bvissza\b/,
];

// On a cart page, a plain "Continue" / "Tovább" button is the step to checkout.
const CART_PAGE =
	/\/(cart|basket|bag|kosar|kosaram|bevasarlokosar)(?=[/.?#!_]|$)/;
const GENERIC_NEXT =
	/^(tovabb|continue|next|next step|proceed|folytatas|kovetkezo|kovetkezo lepes)\W*$/;

// Checked in this order; the first matching stage wins.
const LABEL_PATTERNS: [Stage, RegExp[]][] = [
	[
		"place_order",
		[
			/\bplace (your |my )?order\b/,
			/\bsubmit (your |my )?order\b/,
			/\bcomplete (your |my )?(purchase|order|payment)\b/,
			/\bconfirm (and pay|& pay|order|purchase|payment)\b/,
			/^pay( now| securely)?\b/,
			/\bpay now\b/,
			/\bbuy and pay\b/,
			/\bmegrendel/, // megrendelés, megrendelem, megrendelés elküldése
			/\brendeles (elkuldese|veglegesitese|leadasa|befejezese)\b/,
			/\bfizetesi kotelezettseggel\b/,
			/^fizetek\b/,
			/^fizetes most\b/,
			/\bmost fizetek\b/,
		],
	],
	[
		"buy_now",
		[
			/\bbuy (it )?now\b/,
			/^megveszem\b/,
			/\bazonnali vasarlas\b/,
			/\bvasarlas most\b/,
			/^megvasarolom\b/,
		],
	],
	[
		"checkout",
		[
			/\b(proceed|continue|go) to (secure )?(checkout|payment)\b/,
			/^(secure )?check ?out( now| securely)?$/,
			/^checkout\b/,
			/\bpenztar/, // pénztár, tovább a pénztárhoz, pénztárhoz
			/\btovabb a fizeteshez\b/,
			/^tovabb a (meg)?rendeleshez\b/,
		],
	],
	[
		"view_cart",
		[
			/^(view|go to|see|open) (my |your )?(cart|basket|bag)\b/,
			/^(cart|basket|shopping (cart|basket|bag))$/,
			/\bkosarhoz\b/,
			/^kosar( megtekintese)?$/,
		],
	],
	["add_to_cart", [/\badd to (cart|basket|bag)\b/, /\bkosarba\b/]],
];

// Link targets that reveal intent even when the label is just an icon.
const URL_PATTERNS: [Stage, RegExp][] = [
	["checkout", /\/(checkout|penztar|payment)(?=[/.?#!_]|$)/],
	["view_cart", CART_PAGE],
];

const CLICKABLE =
	'a[href], button, input[type="submit"], input[type="button"], input[type="image"], [role="button"], [role="link"]';

export type Intent = { stage: Stage; element: HTMLElement; label: string };

/** Finds the clickable element behind an event and classifies it. */
export function findIntent(event: Event): Intent | null {
	for (const node of event.composedPath()) {
		if (!(node instanceof HTMLElement)) continue;
		if (!node.matches(CLICKABLE)) continue;
		const stage = classify(node);
		return stage ? { stage, element: node, label: labelOf(node) } : null;
	}
	return null;
}

export function labelOf(el: HTMLElement): string {
	const raw =
		el.getAttribute("aria-label") ||
		(el instanceof HTMLInputElement ? el.value : visibleText(el)) ||
		el.getAttribute("title") ||
		"";
	return normalize(raw);
}

export function classify(el: HTMLElement): Stage | null {
	const label = labelOf(el);
	if (label && label.length <= MAX_LABEL_LENGTH) {
		if (NEGATIVE.some((re) => re.test(label))) return null;
		for (const [stage, patterns] of LABEL_PATTERNS) {
			if (patterns.some((re) => re.test(label))) return stage;
		}
		if (
			GENERIC_NEXT.test(label) &&
			CART_PAGE.test(normalize(location.pathname))
		)
			return "checkout";
		// A bare "Fizetés" (payment) is a pay button, but as a link it's usually an info page.
		if (label === "fizetes" && !(el instanceof HTMLAnchorElement))
			return "place_order";
	}
	const href = el instanceof HTMLAnchorElement ? el.href : "";
	if (href && !label.length) {
		// Icon-only links: fall back to the URL.
		return urlStage(href);
	}
	if (
		href &&
		label.length <= MAX_LABEL_LENGTH &&
		!NEGATIVE.some((re) => re.test(label))
	) {
		return urlStage(href);
	}
	return null;
}

function urlStage(href: string): Stage | null {
	let path: string;
	try {
		const url = new URL(href);
		if (url.origin !== location.origin) return null;
		path = normalize(decodeURIComponent(url.pathname));
	} catch {
		return null;
	}
	for (const [stage, re] of URL_PATTERNS) if (re.test(path)) return stage;
	return null;
}

const SHOP_PATH =
	/\/(cart|basket|bag|checkout|kosar|penztar|product|products|termek|termekek|shop|bolt|webshop|order|rendeles)(\/|\.|$|-)/;

/**
 * True when the page looks like a web shop. Cheap, read-only checks, run only
 * after a matching click: structured product data, price markup, shop-like
 * URL paths, or an add-to-cart button somewhere on the page.
 */
export function isShopPage(): boolean {
	if (SHOP_PATH.test(normalize(location.pathname))) return true;
	if (
		document.querySelector(
			'meta[property="og:type"][content*="product" i], [itemtype*="schema.org/Product" i], [itemtype*="schema.org/Offer" i], [itemprop="price"], [data-cart], [data-product-id]',
		)
	)
		return true;
	for (const script of document.querySelectorAll<HTMLScriptElement>(
		'script[type="application/ld+json"]',
	)) {
		if (
			/"@type"\s*:\s*"(Product|Offer|AggregateOffer|Order|ProductGroup)"/i.test(
				script.text,
			)
		)
			return true;
	}
	const buttons = document.querySelectorAll<HTMLElement>(
		'button, input[type="submit"], a[href]',
	);
	let checked = 0;
	for (const el of buttons) {
		if (++checked > 400) break;
		const stage = classify(el);
		if (stage === "add_to_cart" || stage === "view_cart") return true;
	}
	return false;
}
