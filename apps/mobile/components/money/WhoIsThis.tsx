import type { TeachAsk } from "@moosa/shared";
import { useEffect, useRef, useState } from "react";
import { Unfold } from "@/components/ui";
import { useAsks } from "@/lib/money";
import { askId, currentAsk } from "@/lib/teach";
import { space } from "@/lib/theme";
import { TeachCard } from "./TeachCard";

/**
 * Today's "what was this?" (#199, #235): the shops, people and payments in
 * Moosa can't place yet, one card at a time, at most three. The card on
 * screen stays until its receipt is done, then folds away and the next one
 * comes in.
 */
export function WhoIsThis({
	onIdle,
}: {
	/**
	 * #237: called once nothing is on screen: nothing to ask once loaded, or
	 * the last card has folded away (after its receipt or "Not now").
	 */
	onIdle?: () => void;
}) {
	const query = useAsks();
	const asks = query.data ?? [];
	// The card on screen, kept while its answer is saved and the list refetches.
	const [held, setHeld] = useState<TeachAsk | null>(null);
	const [done, setDone] = useState<string[]>([]);
	const [closing, setClosing] = useState(false);
	const ask = currentAsk(asks, held, done);
	// Whatever is on screen is held from the first moment, so the refetch
	// after an answer never swaps it out under the receipt.
	useEffect(() => {
		if (ask && !held) setHeld(ask);
	}, [ask, held]);
	const idle = !ask && !query.isPending;
	const idleRef = useRef(onIdle);
	idleRef.current = onIdle;
	useEffect(() => {
		if (idle) idleRef.current?.();
	}, [idle]);
	if (!ask) return null;
	const id = askId(ask);
	const all = [...new Set([...done, ...asks.map(askId)])];
	const at = done.length + 1;
	return (
		<Unfold
			key={id}
			open={!closing}
			gap={space.rowGap}
			onClosed={() => {
				setDone((d) => [...d, id]);
				setHeld(null);
				setClosing(false);
			}}
		>
			<TeachCard
				key={id}
				ask={ask}
				step={{ at, of: Math.max(all.length, at) }}
				onEnd={() => setClosing(true)}
			/>
		</Unfold>
	);
}
