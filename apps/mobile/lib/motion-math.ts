// The arithmetic under the moving parts (#104), kept free of React Native so
// the tests can run it. Every function is a worklet: while a bar or a number
// moves, it runs on the UI thread once a frame.

/** The hairline that parts ink from the gradient in a ScoreBar, in points. */
const GAP = 2;
/** The least of the gradient left showing beside an ink lead, in points. */
const MIN_PART = 4;

export type BarParts = {
	/** How wide the gradient fill is, from the left. */
	fill: number;
	/** How wide the ink lead is, from the left. 0: not drawn. */
	lead: number;
	/** The hairline after the lead. 0 when its ink runs to the end of the fill. */
	leadGap: number;
	/** How wide the ink after the fill is. 0: not drawn. */
	rest: number;
	/** The hairline before the rest. 0 when there is no fill to part it from. */
	restGap: number;
};

/**
 * Where a ScoreBar's parts sit for a track `width` points wide. `value` and
 * `lead` are 0..1; `rest` draws the part after the fill in ink too. A still
 * bar and a moving one both ask here, so they can never disagree.
 */
export function barParts(
	width: number,
	value: number,
	lead: number,
	rest: boolean,
): BarParts {
	"worklet";
	const v = Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
	const fill = width * v;
	// The ink lead never squeezes the gradient below a visible sliver, and a
	// lead too thin to show past its own hairline is not drawn at all.
	const l = Number.isNaN(lead) ? 0 : Math.max(0, lead);
	const before =
		l >= v ? fill : Math.min(width * l, Math.max(0, fill - MIN_PART));
	const showLead = before >= GAP * 2;
	const after = rest ? width - fill : 0;
	const showRest = after >= GAP * 2;
	return {
		fill,
		lead: showLead ? before : 0,
		leadGap: showLead && before < fill ? GAP : 0,
		rest: showRest ? after : 0,
		restGap: showRest && fill > 0 ? GAP : 0,
	};
}

/** The whole number a rolling number shows while it is at `value`. */
export function rollText(value: number): string {
	"worklet";
	return String(Math.round(value));
}

/**
 * Whether `to` takes fewer digits than `from`. A number that gets shorter
 * changes the line's layout, so it fades instead of rolling through values
 * too wide for the room it now has.
 */
export function fewerDigits(from: number, to: number): boolean {
	return rollText(to).length < rollText(from).length;
}

export function unfoldFrame(
	at: number,
	full: number,
	gap: number,
	rise: number,
	reduced: boolean,
): {
	opacity: number;
	height: number;
	marginBottom: number;
	translateY: number;
} {
	"worklet";
	const t = Math.min(1, Math.max(0, at));
	if (reduced)
		return { opacity: t, height: full, marginBottom: 0, translateY: 0 };
	return {
		opacity: t,
		height: full * t,
		marginBottom: -gap * (1 - t) + 0,
		translateY: rise * (1 - t),
	};
}
