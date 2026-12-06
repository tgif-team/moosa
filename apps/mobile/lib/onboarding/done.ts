/**
 * Goals are saved one by one at the end; after a failure only the ones not
 * yet saved are sent again, so a retry never saves a goal twice.
 */
export function goalsLeftToSave<T>(cards: readonly T[], saved: number): T[] {
	return cards.slice(Math.max(0, saved));
}
