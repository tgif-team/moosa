import {
	type CounterpartyLabel,
	goalOptionId,
	type TeachAsk,
} from "@moosa/shared";

// The "what was this?" card (#235): plain functions, so the card only draws.

/** How long the receipt ("Filed as Fitness. Undo") stays, in ms. */
export const RECEIPT_MS = 6000;

/** The option a saved answer stands for, or null with only words saved. */
export function savedId(saved: CounterpartyLabel | null): string | null {
	if (!saved?.category) return null;
	return saved.goalId ? goalOptionId(saved.goalId) : saved.category;
}

/** What the card starts with chosen: the saved answer, else Moosa's guess. */
export function firstChoice(
	ask: Pick<TeachAsk, "saved" | "guess">,
): string | null {
	return savedId(ask.saved) ?? ask.guess?.id ?? null;
}

/**
 * The asks to show, one at a time: the one on screen stays (with its
 * receipt) even after a refetch has dropped it, so it never vanishes under
 * the user's finger.
 */
export function currentAsk(
	asks: readonly TeachAsk[],
	held: TeachAsk | null,
	done: readonly string[],
): TeachAsk | null {
	if (held) return held;
	return asks.find((a) => !done.includes(askId(a))) ?? null;
}

export const askId = (a: Pick<TeachAsk, "key" | "direction">) =>
	`${a.direction}|${a.key}`;
