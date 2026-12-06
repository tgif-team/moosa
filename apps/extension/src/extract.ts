// Best-effort page context for the purchase check. Reads ONLY: hostname, page
// title, visible product/cart item names and prices, and the order total.
// Never reads form values, keystrokes, cookies or storage.

import type { Money, PurchaseCheckRequest } from "./api/types";
import { visibleText } from "./detect";

const MAX_ITEMS = 20;
const MAX_NAME = 120;

/** Internal, before mapping to the API contract. */
type RawItem = { name: string; price?: number; currency?: string };

export function extractContext(): PurchaseCheckRequest {
	const jsonLd = fromJsonLd();
	const raw = dedupe([
		...jsonLd.items,
		...fromMicrodata(),
		...fromCartMarkup(),
	]).slice(0, MAX_ITEMS);

	const total = findTotal();
	const pageCurrency =
		total?.currency ??
		metaContent(
			'meta[property="product:price:currency"], meta[property="og:price:currency"]',
		)?.toUpperCase() ??
		jsonLd.currency;

	const pageTitle = clip(document.title || location.hostname, 200);
	const items = raw.map((item) => ({
		name: item.name,
		price: toMoney(item.price, item.currency ?? pageCurrency),
	}));
	// The contract needs at least one item: fall back to og:title, then the page title.
	if (items.length === 0) {
		const og = metaContent('meta[property="og:title"]');
		items.push({
			name: clip(og || pageTitle || location.hostname),
			price: null,
		});
	}

	return {
		site: location.hostname,
		pageTitle,
		items,
		total:
			toMoney(total?.value, total?.currency ?? pageCurrency) ??
			sumPrices(items.map((item) => item.price)),
	};
}

export function sumPrices(prices: (Money | null)[]): Money | null {
	const currency = prices[0]?.currency;
	if (!currency) return null;
	let cents = 0;
	for (const price of prices) {
		if (price?.currency !== currency) return null;
		cents += Math.round(Number(price.amount) * 100);
	}
	return toMoney(cents / 100, currency);
}

/** 24.9 + "EUR" -> { amount: "24.90", currency: "EUR" }; null when unknown. */
export function toMoney(
	value: number | undefined,
	currency: string | undefined,
): Money | null {
	if (value === undefined || !Number.isFinite(value) || value < 0) return null;
	if (!currency || !/^[A-Z]{3}$/.test(currency)) return null;
	const amount = Number.isInteger(value) ? String(value) : value.toFixed(2);
	return { amount, currency };
}

function fromJsonLd(): { items: RawItem[]; currency?: string } {
	const out: RawItem[] = [];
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
			const itemCurrency =
				typeof offer?.priceCurrency === "string"
					? offer.priceCurrency.toUpperCase()
					: undefined;
			currency ??= itemCurrency;
			out.push({
				name: clip(obj.name),
				...(price !== undefined ? { price } : {}),
				...(itemCurrency ? { currency: itemCurrency } : {}),
			});
			return;
		}
		for (const key of ["@graph", "itemListElement", "item", "mainEntity"]) {
			if (key in obj) walk(obj[key], depth + 1);
		}
	}
}

function fromMicrodata(): RawItem[] {
	const out: RawItem[] = [];
	for (const el of document.querySelectorAll<HTMLElement>(
		'[itemtype*="schema.org/Product" i]',
	)) {
		const name = el.querySelector<HTMLElement>('[itemprop="name"]');
		if (!name || !isVisible(name)) continue;
		const priceEl = el.querySelector<HTMLElement>('[itemprop="price"]');
		const price = toNumber(
			priceEl?.getAttribute("content") ?? priceEl?.textContent,
		);
		const currency = el
			.querySelector('[itemprop="priceCurrency"]')
			?.getAttribute("content")
			?.toUpperCase();
		out.push({
			name: clip(visibleText(name)),
			...(price !== undefined ? { price } : {}),
			...(currency ? { currency } : {}),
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

// A row is an element with a singular row class like "cart-item" or
// "kosar-tetel", not a list wrapper ("cart-items") or a BEM part ("cart-item__name").
const ROW_CLASS =
	/^(cart|basket|bag|kosar|order|line)[-_]?(item|lineitem|line-item|tetel|row)$/i;

function isCartRow(el: Element): boolean {
	return (
		el.hasAttribute("data-cart-item") ||
		[...el.classList].some((c) => ROW_CLASS.test(c))
	);
}

function fromCartMarkup(): RawItem[] {
	const out: RawItem[] = [];
	const rows = [...document.querySelectorAll<HTMLElement>(CART_ROW_SELECTOR)]
		.filter(isCartRow)
		// keep only the outermost rows
		.filter((row) => {
			for (let p = row.parentElement; p; p = p.parentElement)
				if (isCartRow(p)) return false;
			return true;
		})
		.filter(isVisible)
		.slice(0, MAX_ITEMS);
	for (const row of rows) {
		const name = firstText(row, [
			'[class*="name" i]',
			'[class*="title" i]',
			'[class*="nev" i]',
			"h2, h3, h4",
			"a",
		]);
		if (!name) continue;
		const priceEl = row.querySelector<HTMLElement>('[class*="price" i]');
		const parsed = parsePrice(visibleText(priceEl));
		out.push({
			name: clip(name),
			...(parsed ? { price: parsed.value, currency: parsed.currency } : {}),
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

/** Text of the first element with visible text, trying selectors in priority order. */
function firstText(root: HTMLElement, selectors: string[]): string {
	for (const selector of selectors) {
		for (const el of root.querySelectorAll<HTMLElement>(selector)) {
			const text = visibleText(el).trim();
			if (text) return text.split("\n")[0]?.trim() ?? "";
		}
	}
	return "";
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

function dedupe(items: RawItem[]): RawItem[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		const key = item.name.toLowerCase();
		if (!item.name || seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}
