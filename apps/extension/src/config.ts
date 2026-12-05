// MoosPause tuning knobs. Change behaviour here, not in the logic files.

/** Kinds of checkout-intent clicks the detector recognises (see detect.ts). */
export type Stage =
	| "add_to_cart" // "Add to cart", "Kosárba"
	| "view_cart" // "View cart", "Kosárhoz", links to /cart
	| "checkout" // "Proceed to checkout", "Tovább a pénztárhoz", links to /checkout
	| "buy_now" // "Buy now", "Megveszem"
	| "place_order"; // "Place order", "Pay now", "Megrendelés"

/**
 * Which stages show the pause. Default: only real commitment points
 * (going to checkout/payment, buy now, final order), never "add to cart" or
 * just looking at the basket, so it doesn't nag while browsing.
 */
export const TRIGGER_STAGES: Record<Stage, boolean> = {
	add_to_cart: false,
	view_cart: false,
	checkout: true,
	buy_now: true,
	place_order: true,
};

/**
 * After the user picks Continue, the same tab is left alone for this long, so
 * one checkout (cart -> checkout -> place order) is paused only once.
 */
export const COOLDOWN_MS = 10 * 60 * 1000;

/** Length of the breathing moment; Continue unlocks after it. */
export const BREATH_MS = 6000;

/** Minimum length of the "why" sentence before Continue unlocks. */
export const MIN_REASON_LENGTH = 8;

/** Maximum reason length accepted by the API (shared reflection schema). */
export const MAX_REASON_LENGTH = 500;

/** API requests slower than this fall back to the built-in question. */
export const API_TIMEOUT_MS = 8000;

/** Used when the API fails or is slower than API_TIMEOUT_MS. */
export const FALLBACK_QUESTION = "Is this something you really want right now?";

/** How long the kind "Leave it" confirmation stays up. */
export const LEAVE_CONFIRMATION_MS = 2600;
