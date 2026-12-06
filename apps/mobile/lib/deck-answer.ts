import type { PurchaseContextKind } from "@moosa/shared";
import type { DeckChoice, DeckItem } from "./deck";
import { useAnswer } from "./money";
import { useSaveContext } from "./purchase-context";

/**
 * Answers one question from the deck outside the deck (#315's morning
 * flow): a purchase of yesterday or today gets its "what was behind it",
 * a person or shop Moosa doesn't know gets its category. The same saves
 * the deck uses (app/(app)/questions.tsx), so the score and Money update
 * the same way.
 */
export function useAnswerItem() {
	const answer = useAnswer();
	const saveContext = useSaveContext();
	return {
		pending: answer.isPending || saveContext.isPending,
		save(
			item: DeckItem,
			a: { choice: DeckChoice | null; words: string | null },
			handlers: { onError: () => void },
		) {
			if (item.kind === "who") {
				answer.mutate(
					{
						key: item.ask.key,
						direction: item.ask.direction,
						...(a.choice ? { category: a.choice.id } : {}),
						note: a.words,
					},
					handlers,
				);
				return;
			}
			if (item.kind === "day" || item.kind === "older") {
				saveContext.mutate(
					{
						id:
							item.kind === "day"
								? item.ask.transactionId
								: item.purchase.transactionId,
						...(a.choice ? { kind: a.choice.id as PurchaseContextKind } : {}),
						note: a.words,
						source: item.kind === "older" ? "later" : "card",
					},
					handlers,
				);
			}
		},
	};
}
