import { DeckRow } from "@/components/deck/DeckRow";
import { deckCopy } from "@/lib/deck";
import { useDeckItems } from "@/lib/deck-data";

/**
 * Money's way into the question deck (#265): "Moosa has 7 questions", one
 * row near the top. Nothing when there is nothing to ask.
 */
export function TeachEntry() {
	const { items } = useDeckItems("all");
	if (items.length === 0) return null;
	return (
		<DeckRow
			title={deckCopy.entry(items.length)}
			body={deckCopy.entryBody}
			count={items.length}
			scope="all"
		/>
	);
}
