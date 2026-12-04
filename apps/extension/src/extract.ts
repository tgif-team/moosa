// Best-effort page context for the purchase check. Reads ONLY: hostname, page
// title, visible product/cart item names and prices, and the order total.
// Never reads form values, keystrokes, cookies or storage.

import type { PurchaseCheckRequest, PurchaseItem } from "./api/types";
import { visibleText } from "./detect";

const MAX_ITEMS = 20;
const MAX_NAME = 120;

export function extractContext(): PurchaseCheckRequest {
	const jsonLd = fromJsonLd();
	const items = dedupe([
		...jsonLd.items,
		...fromMicrodata(),
		...fromCartMarkup(),
	]).slice(0, MAX_ITEMS);

	if (items.length === 0) {
		const og = metaContent('meta[property="og:title"]');
		if (og) items.push({ name: clip(og) });
	}

	const total = findTotal();
	const currency =
		total?.currency ??
		metaContent(
			'meta[property="product:price:currency"], meta[property="og:price:currency"]',
		) ??
		jsonLd.currency;

	return {
		site: location.hostname,
		pageTitle: clip(document.title || location.hostname, 200),
		items,
		...(total ? { total: total.value } : {}),
		...(currency ? { currency } : {}),
	};
}

function fromJsonLd(): { items: PurchaseItem[]; currency?: string } {
	const out: PurchaseItem[] = [];
	let currency: string | undefined;
	for (const script of document.querySelectorAll<HTMLScriptElement>(
		'script[type="application/ld+json"]',
	)) {
		let data: unknown;
		try {
			data = JSON.parse(script.text);
		} catch {
			continue;
		}
		walk(data, 0);
	}
	return { items: out, currency };

	function walk(node: unknown, depth: number): void {
		if (depth > 6 || !node || typeof node !== "object") return;
		if (Array.isArray(node)) {
			for (const n of node) walk(n, depth + 1);
			return;
		}
		const obj = node as Record<string, unknown>;
		const type = ([] as unknown[]).concat(obj["@type"] ?? []).map(String);
		if (type.includes("Product") && typeof obj.name === "string") {
			const offer = ([] as unknown[]).concat(obj.offers ?? [])[0] as
				| Record<string, unknown>
				| undefined;
			const price = toNumber(offer?.price ?? offer?.lowPrice);
			if (typeof offer?.priceCurrency === "string")
				currency ??= offer.priceCurrency;
			out.push({
				name: clip(obj.name),
				...(price !== undefined ? { price } : {}),
			});
			return;
		}
		for (const key of ["@graph", "itemListElement", "item", "mainEntity"]) {
			if (key in obj) walk(obj[key], depth + 1);
		}
	}
}

function fromMicrodata(): PurchaseItem[] {
	const out: PurchaseItem[] = [];
	for (const el of document.querySelectorAll<HTMLElement>(
		'[itemtype*="schema.org/Product" i]',
	)) {
		const name = el.querySelector<HTMLElement>('[itemprop="name"]');
		if (!name || !isVisible(name)) continue;
		const priceEl = el.querySelector<HTMLElement>('[itemprop="price"]');
		const price = toNumber(
			priceEl?.getAttribute("content") ?? priceEl?.textContent,
		);
		out.push({
			name: clip(visibleText(name)),
			...(price !== undefined ? { price } : {}),
		});
	}
	return out;
}

const CART_ROW_SELECTOR = [
	"[data-cart-item]",
	'[class*="cart-item" i]',
	'[class*="cart_item" i]',
	'[class*="cartitem" i]',
	'[class*="basket-item" i]',
	'[class*="basket_item" i]',
	'[class*="line-item" i]',
	'[class*="lineitem" i]',
	'[class*="kosar-tetel" i]',
	'[class*="kosar-item" i]',
	'[class*="order-item" i]',
].join(",");

function fromCartMarkup(): PurchaseItem[] {
	const out: PurchaseItem[] = [];
	const rows = [...document.querySelectorAll<HTMLElement>(CART_ROW_SELECTOR)]
		// keep only the outermost matching rows
		.filter((row) => !row.parentElement?.closest(CART_ROW_SELECTOR))
		.filter(isVisible)
		.slice(0, MAX_ITEMS);
	for (const row of rows) {
		const nameEl = row.querySelector<HTMLElement>(
			'[class*="name" i], [class*="title" i], [class*="nev" i], h2, h3, h4, a',
		);
		const name = visibleText(nameEl).trim();
		if (!name) continue;
		const priceEl = row.querySelector<HTMLElement>('[class*="price" i]');
		const price = parsePrice(visibleText(priceEl))?.value;
		const qtyAttr =
			row.getAttribute("data-quantity") ??
			visibleText(
				row.querySelector<HTMLElement>(
					'[class*="qty" i], [class*="quantity" i], [class*="mennyiseg" i]',
				),
			);
		const quantity = toNumber(qtyAttr);
		out.push({
			name: clip(name),
			...(price !== undefined ? { price } : {}),
			...(quantity !== undefined && Number.isInteger(quantity) && quantity > 0
				? { quantity }
				: {}),
		});
	}
	return out;
}

function findTotal(): { value: number; currency?: string } | undefined {
	const candidates = [
		...document.querySelectorAll<HTMLElement>(
			'[class*="grand-total" i], [class*="order-total" i], [class*="total" i], [id*="total" i], [class*="osszesen" i], [class*="vegosszeg" i]',
		),
	].filter(
		(el) =>
			isVisible(el) && !/sub-?total|reszosszeg/i.test(el.className + el.id),
	);
	for (const el of candidates.reverse()) {
		const parsed = parsePrice(visibleText(el));
		if (parsed) return parsed;
	}
	return undefined;
}

/** Parses "12 990 Ft", "€24.90", "1.299,00 €", "$1,299.00", "HUF 5000". */
export function parsePrice(
	text: string,
): { value: number; currency?: string } | undefined {
	const match = text.match(
		/(€|\$|£|EUR|USD|GBP|HUF|Ft)?\s*(\d{1,3}(?:[ .,  ]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(€|\$|£|EUR|USD|GBP|HUF|Ft)?/i,
	);
	if (!match?.[2] || !(match[1] || match[3])) return undefined;
	const symbol = (match[1] || match[3] || "").toLowerCase();
	const currency =
		symbol === "€" || symbol === "eur"
			? "EUR"
			: symbol === "$" || symbol === "usd"
				? "USD"
				: symbol === "£" || symbol === "gbp"
					? "GBP"
					: "HUF";
	let num = match[2].replace(/[\s  ]/g, "");
	const lastSep = Math.max(num.lastIndexOf("."), num.lastIndexOf(","));
	if (lastSep >= 0 && num.length - lastSep - 1 <= 2) {
		num = `${num.slice(0, lastSep).replace(/[.,]/g, "")}.${num.slice(lastSep + 1)}`;
	} else {
		num = num.replace(/[.,]/g, "");
	}
	const value = Number(num);
	return Number.isFinite(value) ? { value, currency } : undefined;
}

function toNumber(value: unknown): number | undefined {
	if (typeof value === "number")
		return Number.isFinite(value) ? value : undefined;
	if (typeof value !== "string") return undefined;
	const n = Number(value.replace(/[^\d.,-]/g, "").replace(",", "."));
	return Number.isFinite(n) && value.trim() !== "" ? n : undefined;
}

function metaContent(selector: string): string | undefined {
	return (
		document.querySelector<HTMLMetaElement>(selector)?.content?.trim() ||
		undefined
	);
}

function isVisible(el: HTMLElement): boolean {
	return el.getClientRects().length > 0;
}

function clip(text: string, max = MAX_NAME): string {
	const t = text.replace(/\s+/g, " ").trim();
	return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function dedupe(items: PurchaseItem[]): PurchaseItem[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const key = item.name.toLowerCase();
		if (!item.name || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}
