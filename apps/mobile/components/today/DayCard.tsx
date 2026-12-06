import { DeckRow } from "@/components/deck/DeckRow";
import { deckCopy } from "@/lib/deck";
import { useDeckItems } from "@/lib/deck-data";

/**
 * Today's one question row (#265): only purchases that still move today's
 * or yesterday's score, as one slim row ("2 quick ones before your score
 * settles"). It opens the question deck on just those; everything older
 * waits in Money. With nothing to ask there is no row.
 */
export function DayCard() {
	const count = useDayQuestions();
	if (count === 0) return null;
	return (
		<DeckRow title={deckCopy.todayRow(count)} count={count} scope="today" />
	);
}

/** How many questions still move today's or yesterday's score. */
export function useDayQuestions(): number {
	return useDeckItems("today").items.length;
}
